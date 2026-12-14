// Actions for Virtual Office 3D.
//
// The office state (employees, tasks, approval chain, chat, settings) lives
// in ctx.db. Employee replies and production-step outputs are generated with
// ctx.inference from each employee's persona — never canned templates.
//
// Approval flow (owner's rule, updated 2026-12-13: "auto antar karyawan,
// berhenti di final aja"): a brief stops at a RENCANA card and nobody works
// until the owner taps Gas Kerjakan. After that, every intermediate step
// advances AUTOMATICALLY between employees — including the intermediate
// /motion gates — with no owner approval in between. The chain stops only
// at the final review (Review Akhir CEO), where the owner chooses
// OK Lanjut / Revisi / Ulangi / Tahan Dulu. No posting ever happens from
// this artifact; posting stays the owner's decision. The final deliverable is a FINISHED
// PRODUCT bundle produced right after the last approval: the product file
// itself (gambar/video final, or ready-to-post text) + judul + keyword +
// deskripsi/caption siap pakai + the downloadable .txt content package.

import {
defineAction,
z,
type ActionsModule,
type Ctx,
} from "@hatch/space-sdk";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { extractImages, extractText, getDocumentProxy } from "unpdf";
import * as schema from "./schema";

// ---------------------------------------------------------------------------
// Presets & constants (from the owner's approved template)
// ---------------------------------------------------------------------------

export const ROLE_PRESETS = [
  {
    key: "ceo",
    role: "CEO / Direktur Kreatif",
    focus: "Mengunci pilihan, mendelegasikan tugas, review akhir",
    traits: "Tegas, visioner, cepat memutuskan",
    catchphrase: "Kita kunci dulu pilihannya, baru gas.",
    skills:
      "Arah kreatif, kurasi ide, quality gate akhir, Asset Gate sebelum paket dikirim, kunci Gate 5 QC /motion (skill d03ab09) sebelum video dinyatakan siap, gerbang QC SEO landing page (LocalBusiness+FAQPage JSON-LD, og:image/twitter:image, placeholder = lolos bersyarat bukan siap publish)",
    zone: "kantor" as const,
    color: "#f26b1d",
  },
  {
    key: "peneliti",
    role: "Peneliti Tren",
    focus: "Mengumpulkan sinyal tren, membedakan fakta dan opini, usul 3 sudut konten",
    traits: "Penasaran, berbasis data",
    catchphrase: "Datanya ngomong apa? Itu yang kita ikuti.",
    skills: "Riset tren TikTok, cek fakta & klaim, analisis kompetitor, sudut Reach/Relate/Revenue, riset intent pencarian lokal + inventaris data bisnis asli vs placeholder untuk landing page (gerbang QC SEO)",
    zone: "kantor" as const,
    color: "#0e7c86",
  },
  {
    key: "penulis",
    role: "Penulis Naskah",
    focus: "Hook 3 detik pertama, alur konten yang jelas, penutup dengan ajakan bertindak",
    traits: "Hangat, rapi, kuat di hook",
    catchphrase: "Hook dulu yang nendang, sisanya ngalir.",
    skills: "Hook 3 detik, pola Konflik-Kontras-Klimaks, naskah voiceover, CTA, Gate 1 Story & Naskah /motion (intake kode, Bahasa Bayi, engagement dua kali), copy landing page per section + FAQ nyata bahan FAQPage JSON-LD dengan placeholder terlabel konsisten",
    zone: "kantor" as const,
    color: "#7c5cd6",
  },
  {
    key: "desainer",
    role: "Desainer",
    focus: "Riset referensi desain per niche, arah gaya landing page, hierarki visual",
    traits: "Detail, estetis, konsisten dengan brand",
    catchphrase: "Rapi itu bukan bonus, itu standar.",
    skills:
      "Riset referensi desain internet per niche klien (sumber dicatat, pola diambil tanpa menyalin desain/brand orang), design system khas BungRahman, hierarki visual, palet brand, paket animasi landing page (hover, reveal on scroll stagger, hero bertahap, micro-interaction FAQ/CTA, header berbayang, prefers-reduced-motion), safe margin 9:16, thumbnail & cover, Gate 2 Character & Presenter /motion (Master Character Reference Jangkar terkunci, loop animasi presenter)",
    zone: "kantor" as const,
    color: "#d64f8e",
  },
  {
    key: "editor",
    role: "Editor Video Infografis",
    focus: "Storyboard per adegan, animasi teks dan bentuk, timing voiceover, paket render",
    traits: "Tenang, berurutan, teknis",
    catchphrase: "Satu-satu, per adegan, jangan lompat.",
    skills:
      "Storyboard per adegan, format video /motion /roblox /stickman /color-pencil /onthel /plotwist, QC wajib /hidup: Asset Gate, Isaac Check, Send Check, /motion tersinkron skill d03ab09: Gate 3 storyboard + asset checklist, Gate 4 production spec, realistic assets, checklist kartu melayang tanpa kotak luar, ilustrasi flat-real transparan berganti per poin, standar transisi scene, tanpa musik latar, animation principles, motion offset, frontal zoom",
    zone: "kantor" as const,
    color: "#2e9e5b",
  },
  {
    key: "caption",
    role: "Caption / Penjadwal",
    focus: "Caption sesuai platform, cek klaim, penjadwalan setelah persetujuan",
    traits: "Teratur, teliti",
    catchphrase: "Caption aman, klaim aman, baru jadwal.",
    skills: "Caption TikTok, cek klaim, hashtag, paket posting siap salin, paket posting /motion (judul hook, deskripsi + CTA engagement sama, 5-10 hashtag, send destination Paham60Detik/Roblox/Jangan kirim), paket SEO landing page (title/meta/canonical/OG+Twitter incl. og:image, rencana JSON-LD LocalBusiness+FAQPage) untuk gerbang QC SEO server",
    zone: "kantor" as const,
    color: "#c98a12",
  },
  {
    key: "security",
    role: "Keamanan",
    focus: "Patroli area parkir dan keamanan kantor",
    traits: "Waspada, disiplin",
    catchphrase: "Area aman, tim nyaman kerja.",
    skills: "Patroli parkir & dermaga, cek gerbang, laporan keamanan",
    zone: "parkir" as const,
    color: "#44546a",
  },
];

const DEFAULT_NAMES: Record<string, string> = {
  ceo: "Raka",
  peneliti: "Sinta",
  penulis: "Dimas",
  desainer: "Alya",
  editor: "Bima",
  caption: "Nadia",
  security: "Joko",
};

const DEFAULT_SETTINGS: Record<string, string> = {
  brand: "BungRahman",
  niche: "AI & web untuk UMKM dan kreator",
  audience: "UMKM dan kreator di Batam / Indonesia",
  style: "Bahasa Indonesia santai",
  channel: "TikTok @bungrahman_",
  timezone: "Asia/Jakarta",
};

const VIDEO_MODELS = [
  "/motion",
  "/roblox",
  "/stickman",
  "/color-pencil",
  "/onthel",
  "/plotwist",
  "/kids3d",
  "/gantipresenter",
];

// ---------------------------------------------------------------------------
// /motion skill sync (owner order 2026-12-13: "Sinkronkan /motion saja ke
// kantor" — only /motion, the other video models are untouched). Source:
// ~/workspace/custom-skills/motion_graphics_video/SKILL.md at repo commit
// d03ab09 (2026-12-13), which carries realistic assets, animation
// principles, and the newest checklist layout (NO outer box: each point
// is its own floating card, and a flat-real transparent illustration
// changes per point, synced with the highlighted card — no panel box),
// the scene-transition standard, and background music skipped for now.
// The rules below are injected into
// every /motion step prompt and into the production-agent spawn; the
// pipeline itself is Gate 1-5 shaped (MOTION_PIPELINE) and the rendered
// video only becomes "siap" after passing the Gate 5 QC checklist
// (MOTION_QC_CHECKLIST) enforced server-side in saveProductVideo.
// ---------------------------------------------------------------------------

const MOTION_SKILL_VERSION = "d03ab09 (2026-12-13)";

const MOTION_PIPELINE: { name: string; presetKey: string }[] = [
  { name: "Intake Kode & Riset /motion", presetKey: "peneliti" },
  { name: "Gate 1 Story & Naskah /motion", presetKey: "penulis" },
  { name: "Gate 2 Character & Presenter /motion", presetKey: "desainer" },
  { name: "Gate 3 Storyboard & Asset Checklist /motion", presetKey: "editor" },
  { name: "Gate 4 Production Spec /motion", presetKey: "editor" },
  { name: "Caption & Paket Posting /motion", presetKey: "caption" },
  { name: "Review Akhir CEO — Kunci Gate 5 QC /motion", presetKey: "ceo" },
];

function isMotionTask(task: { format: string; videoModel: string }): boolean {
  return task.format === "video" && task.videoModel.trim() === "/motion";
}

const MOTION_STANDARDS = `Standar /motion tersinkron skill ${MOTION_SKILL_VERSION} (wajib, hanya untuk tugas video /motion):
INTAKE KODE: spec dikunci pakai kode 1-10 — 1) Format & panggung (1A vertikal 9:16 720x1280 Kertas Grid + Browser Bar [default], 1B Polos Studio, 1C horizontal 16:9, 1D kotak 1:1, 1E vertikal Visual Topik per Scene full-background beda gambar tiap scene), 2) Engagement (2A komentar kata kunci + pilih nomor [default], 2B pertanyaan terbuka, 2C Save/Share, 2D Follow, 2E Polling), 3) Durasi (3A ikuti suara ±90 detik [default], 3B 60 detik, 3C 30 detik, 3D custom), 4) Palet (4A Hijau Sage #6da544 #f2c94c #1d2a30 #fffef6 #f2762e [default], 4B Biru Langit, 4C Oranye Jangkar, 4D custom), 5) Whiteboard (5A tanpa [default], 5B pakai — whiteboard TIDAK pernah wajib dan hanya muncul bila 5B dipilih), 6) Genre (6A rekomendasi Muse dari judul [default], 6B Horror, 6C Comedy, 6D Drama, 6E Adventure, 6F Thriller, 6G Folklore/History, 6H Educational Storytelling, 6I Sci-Fi, 6J Slice of Life, 6K Hybrid), 7) Gaya visual teknis (7A campuran diputuskan per scene [default], 7B Mock UI, 7C Diagram/skema, 7D Screenshot asli), 8) Presenter (8A Maskot Jangkar [default], 8B tanpa presenter), 9) Narasi (9A Bahasa Bayi Indonesia [default], 9B gaya lain), 10) Suara (10A rekaman suara pemilik sendiri [default], 10B TTS bawaan sebagai fallback yang dinyatakan terang-terangan). Kode yang tidak disebut pemilik = default; "gas" = semua default. Spec terkunci tidak boleh diubah diam-diam di langkah berikutnya; genre yang ditetapkan di Gate 1 terkunci dan tidak diganti diam-diam (perubahan hanya lewat revisi pemilik di review final).
GATE 1-5 BERURUTAN, TIDAK PERNAH DILONCATI — TAPI GATE ANTARA JALAN OTOMATIS ANTAR KARYAWAN (aturan pemilik 2026-12-13): setelah Gas Kerjakan, intake kode dan Gate 1-4 + caption lanjut sendiri dari karyawan ke karyawan TANPA menunggu approval pemilik di tiap gate; satu-satunya titik berhenti untuk approval pemilik adalah review final (Review Akhir CEO — Kunci Gate 5 QC). Jangan menulis hasil gate antara seolah menunggu persetujuan pemilik untuk lanjut: Gate 1 Story (judul, genre utama+pendukung, emosi audiens, mood, premis, konflik utama, naskah penuh per scene, ending, pertanyaan/CTA engagement penutup), Gate 2 Character (presenter dikunci ke Master Character Reference Maskot Jangkar — rambut spiky hitam, kacamata hitam, mata cokelat, polo oranye trim turquoise + logo dada, jam tangan hitam pergelangan kiri, tool belt, celana biru; varian Muslim peci putih + koko putih untuk konten religi — tidak pernah digambar ulang; loop animasi presenter dipakai ulang bila sudah terkunci, hanya dibuat bila belum ada; contoh gaya subtitle pada frame representatif), Gate 3 Storyboard (SATU preview scene representatif + catatan shot tiap panel dalam teks; tiap panel wajib menyebut angle · lens · light, prinsip animasi yang dipakai scene itu, dan offset gerak latar vs presenter), Gate 4 Production (spec produksi per scene: teks narasi, file suara, visual/aset, headline, highlight subtitle, durasi scene, transisi, SFX per scene; semua aset BELUM harus sudah dibangun+diverifikasi sebelum render), Gate 5 Final QC (video jadi dicek terhadap checklist Gate 5 dan dilaporkan jujur per poin, scene yang gagal disebut namanya). Keputusan APPROVE / REVISE / REGENERATE dari pemilik hanya di review final; gate antara tidak menunggu keputusan itu untuk lanjut ke karyawan berikutnya.
NASKAH: struktur hook question -> rebuttal singkat -> teaser list bernomor -> satu fitur/poin per scene -> CTA penutup; hook 1-3 detik pertama, sebab-akibat jelas, payoff menjawab hook, bukan clickbait kosong, fakta dipisah dari fiksi. Bahasa Bayi bila dipilih: kata sangat sederhana + satu analogi keseharian per poin. Engagement muncul DUA kali: awal video dan besar di akhir (kata kunci + pilihan nomor di awal, diulang di penutup dengan janji terkait nomor terbanyak). Tiap scene ±20-25 kata (±7-10 detik VO); jumlah scene mengikuti durasi terkunci.
REALISTIC ASSETS (aturan 2026-12-13): setiap aset visual topik — background, prop, objek, ilustrasi scene, gambar di dalam diagram — wajib REALISTIS / rich painterly naik-kelas hasil AI-generated dan diverifikasi di still read-back. Gambar flat hasil kode dan ikon flat TIDAK lagi diterima sebagai aset topik. Kode hanya memegang yang butuh presisi: layout, teks headline/subtitle, angka, struktur+label diagram, easing motion, parallax, efek ambient. Bila 1E dipilih: tiap scene background full-stage AI-generated rich painterly berlapis depth (foreground/mid/background, mist/atmosphere, soft light rays, tekstur, cinematic lighting palet terkunci), simbol scene detail di tengah-bawah, sepertiga atas lebih tenang/gelap untuk headline/kartu, kanan-bawah tidak ramai untuk presenter, tanpa teks/kata/orang/watermark di background; siluet flat hasil kode hanya fallback bila generate gagal dan dinyatakan jujur di Gate 4. Scene yang topiknya konkret tidak boleh jadi kartu tipografi saja di panggung kosong. Konten religi: tidak pernah menggambarkan Nabi Muhammad — pakai visual simbolik (masjid, cahaya, tangga ke langit, kalender, tasbih).
CHECKLIST + ILUSTRASI PER POIN (aturan terbaru pemilik 2026-12-13, MENGGANTIKAN layout kotak checklist + panel ilustrasi besar di bawahnya): scene checklist/penjelasan TANPA kotak luar — tiap poin adalah KARTU MELAYANG sendiri-sendiri (badge centang + teks) di atas background, masuk stagger dengan spring; headline stiker di atas, presenter kanan-bawah, subtitle stiker kiri-bawah. Ilustrasi BERGANTI PER POIN: tiap poin punya gambarnya sendiri yang cocok dengan poin itu, tampil sinkron dengan kartu poin yang sedang ter-highlight — satu gambar dipakai untuk semua poin GAGAL QC, termasuk di contoh/sample yang dinyatakan standar final. Ilustrasi per poin adalah objek FLAT-REAL: flat-design tapi sangat detail/realistis, background TRANSPARAN, melayang langsung di atas background scene dengan soft shadow, TANPA kotak panel; masuk dengan spring + motion trail, idle floating. Background tidak pernah diam kaku: Ken Burns pelan dengan easing, parallax dua lapis (mist/light layer drift), sparkle sprite, light sweep, ambient floating — semua eased dan motion offset dari presenter. Background + ilustrasi per poin adalah aset AI-generated (diverifikasi still read-back); kode menganimasikannya dan menjaga teks/angka presisi. Scene checklist yang masih memakai kotak luar/panel ilustrasi, atau satu gambar statis untuk semua poin, GAGAL QC Gate 4/5.
STANDAR TRANSISI SCENE (2026-12-13): hard cut di beat narasi adalah default ganti scene/background (headline/kartu spring masuk stagger, Ken Burns background mulai di cut, presenter masuk 0,3-0,5 detik kemudian — motion offset); slide-push untuk ganti langkah tutorial; zoom-through yang BERAKHIR frontal (ditahan 1,5-2 detik) saat masuk materi diagram/penjelasan; fade HANYA untuk penutup/outro; pergantian ilustrasi per poin memakai spring + motion-trail ghost. TIDAK ada crossfade lambat antar scene biasa.
ANIMATION PRINCIPLES (aturan 2026-12-13, delapan prinsip dipakai di tempatnya, tidak semua sekaligus di satu elemen): easing (semua gerak akselerasi/deselerasi, tidak ada gerak linear kecepatan konstan kecuali ambient drift), spring (kartu, stiker headline, badge, presenter pop-in dengan settle lembut), squash & stretch (hanya aksen playful: pop ikon/badge, tekan tombol, pendaratan simbol; halus maks ±8%, TIDAK pernah di blok teks, diagram, atau wajah presenter), follow-through (elemen pengikut terus bergerak setelah elemen utama berhenti), stagger (baris list, bagian diagram, pill, baris headline masuk berurutan jeda ±0,12-0,18 detik), floating (simbol hero + pill idle-float sine lambat amplitudo kecil; ambient latar float di kecepatan parallax, offset dari presenter), sprite (aksen sprite frame-based: sparkle burst, twinkle bintang, animasi ikon kecil; alpha bersih, tidak menutupi teks), motion trail (elemen cepat meninggalkan trail/ghost memudar ±0,3 detik, tidak mengaburkan teks terbaca). Prinsip per scene disebut di catatan Gate 3 dan dicek di Gate 5.
PRESENTER & MOTION OFFSET: presenter Jangkar loop animasi alpha-WebM teredam (muted) di kanan-bawah ±252px lebar pada kanvas 720, gerak bibir ilustratif seolah menjelaskan (tidak pernah diklaim lip-sync persis), loop dipakai ulang dari yang terkunci dan hanya dibuat ulang bila belum ada/varian berubah/pemilik minta. Gerak latar per scene dan gerak presenter WAJIB beda gerakan dan TIDAK pernah mulai/memuncak di frame yang sama: jeda ±0,3-0,5 detik, arah+easing beda, offset loop presenter divariasikan per scene. Scene yang latar+presenternya bergerak serempak GAGAL QC.
AKURASI BRAND & TEKNIS: brand/produk yang disebut naskah wajib aset resmi aslinya (logo/gambar produk resmi dari sumber resmi atau dari pemilik); tidak pernah menggambar logo imitasi/stand-in generik sebagai brand — bila aset resmi tidak didapat, nama brand tampil tipografi polos dan kekurangannya ditandai di gate. Scene teknis wajib visual teknis nyata (diagram/skema/chart akurat atau screenshot produk/interface asli), bukan kartun generik dekoratif. FRONTAL EXPLANATION ZOOM: zoom/push-in ke materi penjelasan terbaca (panel diagram, chart, screenshot, UI produk, cutaway berlabel) wajib BERAKHIR frontal rata: panel tegak lurus frame tanpa tilt/skew/rotasi perspektif di permukaan teks, ditahan ±1,5-2 detik ukuran terbaca, presenter mengecil/geser ke tepi dan tidak menutupi teks, drift Ken Burns berhenti selama hold frontal. Diagram miring 3/4 GAGAL Gate 4/5 walau kata-katanya terbaca.
KINETIC + SUBTITLE + SUARA: kata headline pop satu-satu stagger 5 frame skala 0,7->1, highlight hijau/kuning menyapu kata kunci 8 frame setelah mendarat, headline punch skala 1,07 + shake 2 frame di beat scene, kartu spring dari skala 0,82 rotasi -2,5 derajat, kartu poin checklist melayang masuk stagger spring tanpa kotak luar, transisi scene mengikuti STANDAR TRANSISI SCENE di atas (hard cut beat narasi default, slide-push langkah tutorial, zoom-through berakhir frontal untuk diagram, fade hanya outro, tanpa crossfade lambat). Easing/parallax/cahaya wajib: spring damping ±10-12 atau ease-out, parallax latar 30-50% / kartu ±70% / foreground 100% (presenter kanan-bawah + band caption terkunci), satu arah cahaya dari kiri-atas konsisten semua scene, bayangan offset keras jatuh kanan-bawah warna tinta palet. Subtitle stiker kata-per-kata dari naskah persis: 4 kata sekali tampil di band kiri-bawah, timing proporsional panjang kata terhadap audio scene, kata yang sedang diucapkan stiker hijau, yang sudah terucap stiker putih, band bebas dari presenter kanan-bawah dan kartu di atasnya, maks 2 baris. Durasi scene = panjang audio + 0,8 detik di 30fps. Suara: rekaman pemilik sendiri adalah default (10A); bila belum ada rekaman, fallback TTS bawaan dinyatakan terang-terangan di Gate 4 dan tidak pernah diklaim suara pemilik; tidak mengusulkan voice cloning. SFX CC0 saja, dipilih otomatis tanpa bertanya: whoosh transisi, pop kartu, tick/click baris checklist, sweep/ding highlight, success chime CTA penutup, volume ±0,2-0,35 di bawah narasi, sumber dicatat; bila tidak ada sumber SFX, dinyatakan jujur di Gate 4, bukan video senyap diam-diam. MUSIK LATAR DI-SKIP DULU (keputusan pemilik 2026-12-13: "musik latar skip dulu") sampai pemilik membukanya lagi — jangan menambahkan BGM apa pun; nanti bila dibuka, musik dianalisis beat-nya dan motion disinkronkan ke beat (cut scene, masuk kartu, pergantian ilustrasi per poin mendarat di beat/aksen), musik ducking di bawah narasi, hanya musik CC0/lisensi aman (instrumental lembut/nasheed-style untuk topik religi).
ASSET GATE + HIDUP + ISAAC + SEND: sebelum produksi ada ASSET-CHECKLIST spesifik per item (referensi presenter + loop animasinya, tiap visual/kartu per scene, tiap aset brand resmi, tiap visual teknis/screenshot, tiap file VO per scene, tiap file SFX, font) ditandai ADA (ada+terverifikasi) atau BELUM; semua BELUM dibangun+diverifikasi SEBELUM render penuh — render adalah langkah TERAKHIR, bukan tempat menemukan aset hilang. HIDUP: presenter hidup dari loop animasinya, tiap scene ≥1 ambient motion di layer dekor (ayunan tanaman, drift awan, jarum jam, blob breathing) di kecepatan parallax latar, foley kontak on-screen + room tone sangat rendah di bawah narasi supaya cut tidak jatuh ke senyap digital, prop/kartu punya ingatan (baris tercentang tetap tercentang di scene berikutnya, dicatat di Continuity Ledger). Isaac Check di Gate 2/3/5: satu identitas terkunci dari satu referensi bersih (bukan sheet multi-pose tebakan), gambar referensi menang atas kalimat (bila aset dan teks scene bertentangan, perbaiki ASET-nya), "cinematic" bukan spec kamera — tiap panel menyebut angle · lens · light. Send Check di Gate 3/5: bahan tanpa flat fill besar (tekstur/grain halus + sistem bayangan offset), cahaya satu sistem dengan bounce tint, panel terbingkai ber-depth bukan tempelan flat seragam (dengan pengecualian frontal zoom di atas).
RENDER + DELIVER: master mengikuti spec format terkunci (default vertikal: compose 720x1280, render scale 1,5 = 1080x1920 h264, verifikasi ffprobe durasi/ukuran/stream audio; format lain mengikuti spec-nya). Safe zone dicek overlay still di Gate 5 (kanvas 720x1280: x 80-592, y 192-832) dan dilaporkan jujur elemen mana di luar zona konservatif itu, tidak pernah diklaim lolos bila tidak. Paket siap posting selalu menyertai video jadi: satu judul pendek hook + keyword topik, deskripsi 1-3 kalimat berakhir CTA engagement yang sama dengan di video, 5-10 hashtag campuran topik/brand/discovery (#Shorts #FYP). Bila platform mewajibkan label AI untuk audio/visual realistis, paket posting menginstruksikan mengaktifkan label info AI. SEND DESTINATION: pilihan kirim final menyebut TUJUAN, tidak pernah "Kirim" polos — opsinya Kirim ke Paham60Detik, Kirim ke Roblox, dan Jangan kirim; kantor tidak pernah mengirim/memposting sendiri, pemilik yang memilih dan memutuskan.`;

// Gate 5 Final QC checklist for /motion (skill d03ab09). The production
// agent scores every point on the rendered file; saveProductVideo grants
// "siap" only when the report covers the whole checklist and all pass.
const MOTION_QC_CHECKLIST = [
  "Spec intake kode terkunci dipatuhi persis (format/panggung, engagement, durasi, palet, whiteboard hanya bila 5B, genre, gaya visual teknis, presenter, narasi, suara) — tidak ada yang berubah diam-diam dari spec terkunci di intake (kode yang tidak disebut pemilik = default).",
  "Gate 1-4 berurutan selesai otomatis antar karyawan (tanpa approval per gate) dan paket finalnya disetujui pemilik di review akhir; cerita utuh hook 1-3 detik -> rebuttal -> teaser bernomor -> poin per scene -> payoff -> CTA, engagement muncul di awal dan besar di akhir, fakta terpisah dari fiksi, bukan clickbait kosong.",
  "Presenter Maskot Jangkar sesuai Master Character Reference di semua scene (atau tanpa presenter bila 8B): loop animasi teredam dengan gerak bibir terlihat, kedip, dan tepi keying bersih; tidak digambar ulang, tidak diklaim lip-sync persis.",
  "Motion offset: gerak latar dan presenter beda gerakan dengan jeda ±0,3-0,5 detik, tidak pernah mulai/memuncak serempak; offset loop presenter bervariasi per scene.",
  "Realistic assets: semua aset visual topik (background/prop/ilustrasi/diagram imagery) realistis rich painterly AI-generated terverifikasi still; tidak ada gambar flat hasil kode/ikon flat sebagai aset topik; kode hanya layout/teks/angka/struktur diagram/motion. Scene 1E background full-stage beda gambar tiap scene, tidak ada scene panggung kosong/tipografi saja untuk topik konkret.",
  "Checklist + ilustrasi per poin: scene checklist TANPA kotak luar — tiap poin kartu melayang sendiri (badge centang + teks) masuk stagger spring di atas background; ilustrasi flat-real detail/realistis background transparan melayang dengan soft shadow TANPA kotak panel, BERGANTI per poin sinkron dengan kartu yang ter-highlight (satu gambar untuk semua poin = gagal), masuk spring + motion trail dan idle floating; background bergerak eased (Ken Burns pelan, parallax dua lapis, sparkle, light sweep), tidak diam kaku.",
  "Animation principles: easing di semua gerak (tidak ada gerak linear kecuali ambient drift), spring settle kartu/headline/badge/presenter, squash & stretch maks ±8% hanya di aksen playful (tidak di teks/diagram/wajah presenter), follow-through, stagger ±0,12-0,18 detik, floating hero/pill, sprite accent bersih tidak menutupi teks, motion trail memudar ±0,3 detik tanpa mengaburkan teks.",
  "Akurasi brand & teknis: aset brand resmi asli (atau nama brand tipografi polos + kekurangan ditandai, tanpa logo imitasi); visual teknis nyata akurat; zoom penjelasan berakhir frontal rata ditahan ±1,5-2 detik terbaca, presenter tidak menutupi teks, tanpa diagram miring 3/4.",
  "Asset Gate + HIDUP + Isaac + Send: semua item ASSET-CHECKLIST berstatus ADA terverifikasi sebelum render; tidak ada rentang 3 detik tanpa micro-motion presenter DAN tanpa ambient stage (cek muted 1x), room tone kontinu, kontinuitas prop/kartu terjaga; identitas satu referensi terkunci, aset cocok dengan teks scene, tiap panel angle · lens · light terwujud; bahan tanpa flat fill besar, satu sistem cahaya kiri-atas dengan bounce, panel terbingkai ber-depth.",
  "Audio & subtitle: narasi jelas kontinu (suara pemilik bila 10A, atau TTS dinyatakan jujur bila fallback — tidak diklaim suara pemilik), SFX CC0 hadir di beat gerak tercampur di bawah narasi tanpa menutupi kata, TANPA musik latar/BGM (di-skip dulu sampai pemilik membuka lagi), subtitle stiker akurat terhadap audio tanpa typo, tiap kata sinkron tidak muncul sebelum suaranya, maks 2 baris, band caption bebas presenter/kartu.",
  "Teknis render: transisi mengikuti standar (hard cut di beat narasi default, slide-push ganti langkah tutorial, zoom-through berakhir frontal ditahan 1,5-2 detik untuk diagram, fade hanya outro, pergantian ilustrasi per poin spring + motion-trail ghost, tanpa crossfade lambat antar scene biasa), parallax dua layer + satu arah cahaya bayangan konsisten semua scene, master sesuai spec format terkunci (default vertikal 1080x1920) dengan stream audio terverifikasi ffprobe, safe zone dicek overlay dan dilaporkan jujur (elemen di luar zona disebut, tidak diklaim lolos).",
  "Paket siap posting menyertai: judul hook + keyword, deskripsi 1-3 kalimat berakhir CTA engagement yang sama dengan video, 5-10 hashtag, instruksi label info AI bila platform mewajibkan; pilihan kirim menyebut tujuan (Kirim ke Paham60Detik / Kirim ke Roblox / Jangan kirim) dan belum ada yang dikirim/diposting.",
];

/**
 * Per-step work guide for /motion tasks, injected into submitStep so each
 * office step produces exactly its gate deliverable. Gates run in order
 * and are never skipped, but intermediate gates advance automatically
 * between employees (owner rule 2026-12-13); only the final review stops
 * for the owner's approval.
 */
function motionStepGuide(stepIndex: number): string {
  const guides = [
    `Langkahmu adalah INTAKE KODE + RISET /motion (sebelum Gate 1, belum ada produksi apa pun). Hasil kerjamu wajib berisi: (1) JUDUL video dari brief; (2) TABEL SPEC KODE 1-10 lengkap — untuk tiap nomor tulis kode terpilih + artinya, tandai mana yang disebut pemilik di brief dan mana yang default (kode yang tidak disebut = default, "gas" = semua default; kode tidak valid/ambigu ditandai untuk ditanyakan, jangan ditebak); (3) rekomendasi genre bila 6A (genre utama + pendukung, mood, konflik utama, potensi engagement) atau genre pilihan pemilik bila disebut; (4) riset fakta: pisahkan tegas fakta dari brief, hipotesis/opini, dan klaim yang belum boleh dipakai (angka/harga/testimoni tanpa bukti) — data yang belum tersedia ditulis terus terang, jangan mengarang; (5) 3 sudut konten Reach/Relate/Revenue dan rekomendasi utamanya; (6) penutup: spec kode ini langsung dipakai langkah berikutnya secara otomatis antar karyawan tanpa menunggu approval pemilik (kode ambigu ditandai dan memakai default; pemilik menilai keseluruhan paket di review final, di sana dia bisa meminta revisi). Jangan menulis naskah penuh di langkah ini.`,
    `Langkahmu adalah GATE 1 STORY & NASKAH /motion. Berdasarkan spec kode + riset yang terkunci di intake, hasil kerjamu adalah paket konsep Gate 1 lengkap: judul, genre utama + pendukung, emosi target audiens, mood, premis, konflik utama, NASKAH PENUH per scene bernomor (tiap scene ±20-25 kata; struktur hook question -> rebuttal singkat -> teaser list bernomor -> satu poin per scene -> CTA penutup; hook 1-3 detik pertama; engagement kata kunci + pilihan nomor ditanam di awal dan diulang besar di penutup sesuai kode 2; Bahasa Bayi + satu analogi keseharian per poin bila 9A), ending/payoff yang menjawab hook, dan pertanyaan/CTA engagement penutup persisnya. Jumlah scene mengikuti durasi terkunci (kode 3). Fakta terpisah dari fiksi; jangan mengarang angka/harga/testimoni. Genre yang ditetapkan di langkah ini terkunci dan tidak diganti diam-diam di gate berikutnya.`,
    `Langkahmu adalah GATE 2 CHARACTER & PRESENTER /motion. Hasil kerjamu wajib berisi: (1) kunci presenter sesuai kode 8 — bila 8A: Master Character Reference Maskot Jangkar ditulis persis (rambut spiky hitam, kacamata hitam, mata cokelat, polo oranye trim turquoise + logo dada, jam tangan hitam pergelangan kiri, tool belt, celana biru; varian Muslim peci putih + koko putih bila konten religi) dan dinyatakan tidak pernah digambar ulang/diubah; bila 8B: nyatakan tanpa presenter dan bagaimana panggung tetap hidup; (2) rencana loop animasi presenter: loop terkunci yang sudah ada dipakai ulang apa adanya, loop baru hanya dibuat bila belum ada untuk varian itu (gerak bibir seolah menjelaskan, gestur tangan kecil, kedip, gerak kepala halus, waist-up, background polos untuk di-keying alpha; audio klip dibuang, loop teredam; gerak bibir ilustratif, bukan lip-sync persis) — statusnya ditulis jujur ADA/BELUM, jangan mengklaim loop/aset sudah ada bila belum terverifikasi; (3) contoh gaya subtitle stiker pada satu frame representatif (deskripsi presisi: 4 kata sekali tampil band kiri-bawah, kata terucap stiker hijau, sudah terucap putih, maks 2 baris, bebas presenter kanan-bawah); (4) Isaac Check karakter: satu referensi bersih terkunci + identitas ditulis dalam kata, bukan sheet multi-pose tebakan.`,
    `Langkahmu adalah GATE 3 STORYBOARD & ASSET CHECKLIST /motion. Hasil kerjamu wajib berisi: (1) SATU preview scene representatif dideskripsikan presisi (komposisi panggung sesuai kode 1, posisi headline/kartu/presenter/caption) — /motion tidak memakai storyboard sheet per scene; (2) CATATAN SHOT tiap panel/scene dalam teks bernomor mengikuti naskah Gate 1: visual utama scene, teks layar/headline + kata kunci highlight, angle · lens · light (wajib ketiganya, "cinematic" saja tidak diterima), prinsip animasi yang dipakai scene itu (dari delapan prinsip, sebut namanya), offset gerak latar vs presenter (±0,3-0,5 detik, arah/easing beda), ambient motion HIDUP scene itu, dan kontinuitas prop/kartu dari scene sebelumnya; scene checklist menyebut kartu poin melayang tanpa kotak luar + ilustrasi flat-real transparan BERBEDA untuk tiap poin (sinkron highlight kartu, tanpa kotak panel) dan background bergeraknya (Ken Burns/parallax/sparkle/light sweep); tiap panel juga menyebut transisi masuknya sesuai standar transisi scene; scene teknis menyebut visual teknis nyatanya + rencana frontal zoom; scene 1E menyebut background full-stage realistisnya sendiri; (3) ASSET-CHECKLIST spesifik per item untuk video ini (referensi presenter + loop, tiap visual/kartu per scene, aset brand resmi, visual teknis/screenshot, file VO per scene, file SFX, font) masing-masing ditandai ADA/BELUM dengan jujur — item yang belum terverifikasi adalah BELUM; (4) Isaac Check + Send Check storyboard.`,
    `Langkahmu adalah GATE 4 PRODUCTION SPEC /motion. Hasil kerjamu adalah spec produksi per scene yang siap dirender: untuk tiap scene tulis teks narasi persis, file suara (rekaman pemilik 10A atau TTS fallback 10B dinyatakan terang-terangan — tidak pernah mengklaim TTS sebagai suara pemilik), visual/aset yang dipakai (realistic assets; untuk scene checklist: kartu poin melayang tanpa kotak luar + ilustrasi flat-real transparan berbeda per poin sinkron highlight, tanpa kotak panel), headline + kata kunci highlight, highlight subtitle, durasi scene (audio + 0,8 detik, 30fps), transisi sesuai standar transisi scene, SFX CC0 yang dipilih untuk beat scene itu (whoosh/pop/tick/ding/success, volume di bawah narasi), prinsip animasi + motion offset scene itu. Tutup dengan: status ASSET-CHECKLIST final (semua item ADA/BELUM — item BELUM adalah blocker yang wajib dibangun+diverifikasi sebelum render, sebutkan satu-satu; jangan menyatakan siap render bila masih ada BELUM), musik latar di-skip dulu (tanpa BGM sampai pemilik membuka lagi), rencana render master sesuai spec format (default compose 720x1280 render 1080x1920), dan rencana cek still + safe zone sebelum render penuh.`,
    `Langkahmu adalah CAPTION & PAKET POSTING /motion. Hasil kerjamu adalah paket siap posting final: (1) satu judul utama pendek hook-driven membawa keyword topik; (2) deskripsi 1-3 kalimat dalam bahasa video yang berakhir CTA engagement yang SAMA dengan di dalam video; (3) 5-10 hashtag campuran topik, tool/brand, dan discovery (#Shorts #FYP); (4) keyword list; (5) instruksi label info AI bila platform mewajibkan untuk audio/visual realistis; (6) pilihan kirim final menyebut TUJUAN persis: Kirim ke Paham60Detik / Kirim ke Roblox / Jangan kirim — pemilik yang memilih setelah video jadi, kantor tidak mengirim/memposting apa pun. Cek setiap klaim terhadap brief + naskah Gate 1; jangan mengarang angka/harga/testimoni.`,
    `Langkahmu adalah REVIEW AKHIR CEO — KUNCI GATE 5 QC /motion. Hasil kerjamu wajib berisi: (1) verifikasi Gate 1-4 + caption sudah berurutan selesai otomatis antar karyawan dan spec kode terkunci dipatuhi (sebutkan spec finalnya ringkas; langkah ini adalah satu-satunya titik approval pemilik, jadi ringkas juga hal yang perlu dia nilai sebelum OK Lanjut); (2) status ASSET-CHECKLIST (item BELUM yang masih tersisa disebut sebagai blocker produksi yang wajib selesai sebelum render); (3) CHECKLIST GATE 5 FINAL QC yang akan diterapkan ke file video jadi persis seperti standar /motion (spec, cerita, presenter, motion offset, realistic assets, checklist kartu melayang tanpa kotak + ilustrasi flat-real transparan berganti per poin, standar transisi scene, tanpa musik latar, animation principles, akurasi brand/teknis + frontal zoom, Asset Gate/HIDUP/Isaac/Send, audio/subtitle, teknis render + safe zone jujur, paket posting + send destination); (4) keputusan kesiapan produksi: video hanya berstatus siap bila Gate 5 lolos semua poin pada file jadi, gagal = perlu revisi dengan poin gagalnya, bukan diklaim siap. Persetujuan pemilik di langkah ini memicu produksi render + Gate 5 QC; belum ada yang diposting/dikirim.`,
  ];
  const guide = guides[stepIndex] ?? guides[guides.length - 1] ?? "";
  return `\n\nIni tugas video /motion yang tersinkron ke skill /motion ${MOTION_SKILL_VERSION}. ${guide}\n${MOTION_STANDARDS}`;
}

// Landing Page product standard (owner's rule, superdesign principles
// applied in-house — no external skill install, no third-party login):
// anti AI-slop design + local-SEO HTML for UMKM websites.
const LANDING_STANDARDS = `Standar Landing Page kantor (wajib):
MODEL HIBRIDA (keputusan pemilik): fondasi tetapnya design system khas BungRahman — struktur SEO/mobile yang sama di semua landing page, hierarki tegas dengan hook dominan, aksen oranye brand #f26b1d + teal #0e7c86, tipografi sans tebal bersih (Plus Jakarta Sans atau system sans), kartu membulat, spacing lega, CTA tunggal yang jelas, skeleton gambar anti-CLS, performa ringan. Di atas fondasi itu, Alya (desainer) WAJIB riset referensi desain di internet berdasarkan niche klien sebelum mendesain — pola layout, warna, dan tipografi yang cocok untuk niche tersebut — mencatat sumber referensinya (nama + URL), mengambil polanya saja tanpa menyalin desain, aset, atau brand orang lain. Hasil riset niche + design system khas BungRahman digabung menjadi arah gaya per landing page, lalu lanjut otomatis ke langkah berikutnya antar karyawan tanpa menunggu approval pemilik di langkah ini; pemilik menilai keseluruhan paket (termasuk arah gaya ini) di review final sebelum file HTML diproduksi.
DESAIN anti AI-slop: arah desain jelas dan berkarakter sesuai bisnisnya (bukan layout generik default, bukan gradient ungu-biru klise, bukan kartu seragam tanpa hierarki); design system konsisten (palet warna terbatas, skala tipografi, spacing berirama, radius/shadow satu bahasa); hierarki visual kuat; hero dengan satu H1 yang spesifik, subheadline penjelas, dan CTA tunggal yang jelas; bukti kepercayaan yang jujur (proses kerja, area layanan, garansi/ketentuan hanya bila ada di brief — jangan mengarang testimoni, rating, jumlah pelanggan, atau logo klien); mobile-first, nyaman dibaca dan diketuk di ponsel.
SEO HTML (gerbang wajib, diperiksa server sebelum status siap — lihat GERBANG QC SEO di bawah): tepat satu H1; struktur semantik header/main/section/footer dengan H2/H3 berurutan; title tag dan meta description unik berisi keyword utama + lokasi; canonical; Open Graph lengkap (og:title, og:description, og:image WAJIB) + Twitter card lengkap (twitter:card, twitter:title, twitter:description, twitter:image WAJIB) — og:image/twitter:image boleh menunjuk placeholder terlabel di domain contoh (mis. https://domain-bisnis-anda.com/og-image.jpg) selama foto/domain asli belum ada, tapi tag-nya wajib ada dan placeholder-nya wajib disebut di checklist sebelum publish; JSON-LD WAJIB dua-duanya: (1) LocalBusiness atau subtype yang sesuai niche (mis. AutoRental untuk rental mobil, Restaurant, BeautySalon, ProfessionalService) dan (2) FAQPage berisi pertanyaan-jawaban FAQ nyata yang sama dengan section FAQ di halaman; Service/Offer JSON-LD ditambahkan bila relevan (layanan/harga per item), bukan pengganti LocalBusiness+FAQPage. Isi JSON-LD dari data bisnis asli di brief/materi; bila data belum ada pakai placeholder terlabel yang SAMA PERSIS seperti di konten (mis. name "[NAMA RENTAL]", areaServed "[KOTA]") atau hilangkan field-nya dan catat di checklist — JANGAN PERNAH mengarang alamat, telepon, jam buka, harga, atau rating; aggregateRating/review hanya boleh ada dari data asli, tidak pernah placeholder. Alt text deskriptif wajib di SEMUA img, aria-label untuk ikon/SVG bermakna; anchor section bersih (#layanan, #keunggulan, #faq, #kontak); konten menjawab intent pencarian lokal UMKM (layanan + kota) secara natural; FAQ menjawab pertanyaan nyata calon pelanggan; performa cepat (satu file HTML mandiri, CSS inline seminimal mungkin, tanpa library eksternal, gambar SVG/CSS ringan, lazy-load untuk media di bawah fold bila ada, font efisien); aksesibilitas (kontras cukup, label jelas, fokus keyboard terlihat, target ketuk besar); CTA WhatsApp/kontak jelas dan berulang di titik keputusan. Data yang tidak ada di brief (nama bisnis, kota, nomor WhatsApp, domain, alamat, harga) jangan dikarang: pakai placeholder terlabel yang konsisten di konten, JSON-LD, dan checklist sebelum publish untuk diganti pemilik.
DOKUMEN CLIENT (keputusan pemilik 2026-12-13): pemilik bisa mengunggah dokumen referensi calon client ke tugas — gambar JPG/PNG/WebP dan/atau PDF company profile. Isi dokumen itu adalah SUMBER KEBENARAN data bisnis tugas ini (nama bisnis, kota/area layanan, alamat, WhatsApp, jam operasional, layanan, harga) untuk mengisi konten, mengganti placeholder, dan mengisi JSON-LD LocalBusiness/FAQPage; jangan mengarang data di luar dokumen/brief, dan tandai sumbernya. Teks PDF diekstrak otomatis untuk konteks karyawan; gambar produk/layanan/logo di dalam PDF diekstrak otomatis menjadi aset gambar lampiran yang bisa dipilih untuk produk akhir (mengganti slot placeholder, diberi label sumber client, alt deskriptif) — batasnya: maksimal 8 gambar dari 15 halaman pertama dan PDF hasil scan tanpa lapisan teks tidak terbaca teksnya, jadi bila gambar/teks penting belum tertangkap, minta pemilik mengunggah gambarnya terpisah, jangan mengklaim sudah memakai yang tidak ada.
GERBANG QC SEO SERVER-SIDE (keputusan pemilik 2026-12-13 setelah audit landing page rental mobil yang JSON-LD-nya hanya Service+Offer tanpa LocalBusiness/FAQ dan tanpa og:image): sebelum produk landing dinyatakan "siap", server memeriksa file HTML final poin per poin — tepat 1 H1, title, meta description, canonical, og:title, og:description, og:image, twitter:card, twitter:image, JSON-LD LocalBusiness/subtype, JSON-LD FAQPage, alt text di semua img, viewport, plus struktur standar kantor (doctype, header/main/footer, FAQ details/summary, slot gambar anti-CLS, lazy/fetchpriority/srcset, checklist sebelum publish, CTA WhatsApp sticky). Satu poin saja hilang = status "perlu_revisi" dan pesan gagalnya menyebut poin yang kurang — tidak pernah dinyatakan siap. Placeholder data bisnis ([KOTA], [NAMA RENTAL], harga final, domain canonical contoh, og:image placeholder, slot gambar placeholder, nomor WhatsApp placeholder) BOLEH ada selama data asli belum diberikan, tapi produknya berstatus "lolos bersyarat / perlu data" (bukan siap publish) dan checklist sebelum publish menyebut satu per satu placeholder yang wajib diganti data asli.
SLOT GAMBAR anti-CLS: setiap slot gambar wajib skeleton placeholder dengan rasio aspek terkunci (CSS aspect-ratio + atribut width/height pada img) supaya tidak ada layout shift saat gambar asli dimuat; alt text deskriptif; srcset/sizes responsif; gambar hero loading="eager" fetchpriority="high", gambar di bawah fold loading="lazy" decoding="async". Skeleton harus jelas terlihat sebagai placeholder (label terbaca "Placeholder — wajib diganti foto/aset asli berlisensi sebelum publish", ditandai data-placeholder dan id slot), dan checklist final di komentar HTML menandai slot mana saja yang masih placeholder. Jangan memakai foto acak/stok yang bisa disalahartikan sebagai portofolio pemilik.
MOBILE-FRIENDLY terverifikasi: viewport meta benar (width=device-width, initial-scale=1); layout mobile-first tanpa horizontal scroll di lebar 360-430px; teks body minimal 16px terbaca tanpa zoom; target sentuh tombol/link minimal 44px; CTA WhatsApp sticky di bawah layar pada mobile (mudah dijangkau jempol, tidak menutupi konten); gambar responsif tidak melebihi lebar layar; tabel/konten lebar dibungkus wadah yang bisa digeser aman atau ditumpuk; tampilan diuji pada lebar 360-430px sebelum dinyatakan siap.
PAKET ANIMASI WAJIB (disetujui pemilik dari test landing page solar panel — bukan opsional, bukan hiasan tambahan): (1) hover effect pada tombol CTA (terangkat), kartu (lift halus), dan link (underline bergeser dan/atau opacity), dilengkapi focus-visible yang jelas untuk keyboard dan state active untuk sentuhan; (2) animasi reveal on scroll — section/kartu/item muncul fade + naik halus sekali saat masuk layar, kartu/item segrup muncul berurutan (stagger sekitar 90ms per elemen); (3) animasi masuk hero bertahap sekali saat halaman dibuka (hook/stiker, H1, subheadline, CTA, slot foto hero); (4) micro-interaction FAQ details/summary (konten jawaban fade + slide saat dibuka) dan CTA WhatsApp sticky mobile yang slide-up masuk; (5) header sticky yang berbayang saat halaman di-scroll. Syarat kerasnya: transisi dan animasi HANYA memakai transform dan opacity (bayangan header muncul tanpa transisi box-shadow; tidak ada transisi width/height/margin/padding/background/border), durasi 150-600ms dengan easing natural, reveal dan hero sekali jalan tidak berulang, animasi tidak menghalangi membaca atau mengklik, prefers-reduced-motion dihormati penuh (animasi/transisi dan hover transform mati, konten langsung terlihat), dan tanpa JavaScript semua konten tetap terlihat utuh (keadaan awal tersembunyi hanya boleh ditambahkan oleh JavaScript, tidak pernah ditulis permanen di CSS). Animasi tidak boleh merusak SEO, mobile-friendly, skeleton gambar anti-CLS, atau performa: tidak ada layout shift, tidak ada library animasi eksternal; shimmer/pulse skeleton gambar bila dipakai hanya transform/opacity dalam rentang durasi yang sama dan mati saat reduced-motion. Hook markup wajib supaya paket ini jalan: header semantik yang sticky, hero ditandai data-hero (atau class hero), elemen yang di-reveal ditandai data-reveal (kartu/item segrup berada dalam satu parent yang sama supaya stagger-nya berurutan; jangan menandai section pembungkus dan isinya sekaligus), FAQ memakai details/summary, CTA sticky memakai class cta-wa-sticky. Saat finalisasi, server menyuntikkan lapisan animasi kantor yang menjalankan paket ini ke HTML final — tugas tim adalah menyediakan hook di atas dan menjaga CSS sendiri tetap dalam syarat transform/opacity 150-600ms, bukan menulis JavaScript reveal/header duplikat.`;

// Production pipeline: step name -> preset key of the owning role.
const PIPELINE: { name: string; presetKey: string }[] = [
  { name: "Riset & Sudut Konten", presetKey: "peneliti" },
  { name: "Naskah & Hook", presetKey: "penulis" },
  { name: "Visual & Storyboard", presetKey: "editor" },
  { name: "Caption & Paket Posting", presetKey: "caption" },
  { name: "Review Akhir CEO", presetKey: "ceo" },
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type Db = ReturnType<Ctx["db"]>;

async function ensureSeeded(db: Db) {
  const existing = await db.select().from(schema.employees).limit(1);
  if (existing.length === 0) {
    let bed = 0;
    for (const preset of ROLE_PRESETS) {
      bed += 1;
      await db.insert(schema.employees).values({
        name: DEFAULT_NAMES[preset.key] ?? preset.role,
        role: preset.role,
        presetKey: preset.key,
        focus: preset.focus,
        traits: preset.traits,
        catchphrase: preset.catchphrase,
        skills: preset.skills,
        zone: preset.zone,
        bedNumber: bed,
        color: preset.color,
        status: "idle",
      });
    }
  }
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    const row = await db
      .select()
      .from(schema.settings)
      .where(eq(schema.settings.key, key))
      .limit(1);
    if (row.length === 0) {
      await db.insert(schema.settings).values({ key, value });
    }
  }
  await seedMemoriesOnce(db);
  await syncMotionSkillOnce(db);
  await syncAutoFlowOnce(db);
  await syncLandingSeoOnce(db);
}

async function addMessage(
  db: Db,
  args: {
    sender: "owner" | "employee" | "system";
    employeeId?: number | null;
    text: string;
    taskId?: number | null;
  },
) {
  await db.insert(schema.messages).values({
    sender: args.sender,
    employeeId: args.employeeId ?? null,
    text: args.text,
    taskId: args.taskId ?? null,
  });
}

async function employeeByPreset(db: Db, presetKey: string) {
  const rows = await db
    .select()
    .from(schema.employees)
    .where(eq(schema.employees.presetKey, presetKey))
    .limit(1);
  return rows[0] ?? null;
}

async function setEmployeeStatus(
  db: Db,
  employeeId: number,
  status: "idle" | "working" | "break" | "resting",
  taskId: number | null,
) {
  await db
    .update(schema.employees)
    .set({ status, currentTaskId: taskId })
    .where(eq(schema.employees.id, employeeId));
}

function personaLine(emp: {
  name: string;
  role: string;
  focus: string;
  traits: string;
  catchphrase: string;
  skills: string;
}) {
  return `Nama: ${emp.name}. Peran: ${emp.role}. Fokus kerja: ${emp.focus}. Sifat: ${emp.traits}. Kata khas: "${emp.catchphrase}". Keahlian: ${emp.skills}.`;
}

// ---------------------------------------------------------------------------
// Per-employee brain: memories & learning notes (employee_memories)
// ---------------------------------------------------------------------------

type MemoryCategory =
  | "pelajaran"
  | "preferensi_owner"
  | "kesalahan_dihindari"
  | "pola_disetujui"
  | "log_kerja"
  | "catatan_owner";
type MemorySource =
  | "seed"
  | "owner"
  | "approved"
  | "revision"
  | "redo"
  | "worklog";

const MEMORY_CATEGORY_LABELS: Record<MemoryCategory, string> = {
  pelajaran: "Pelajaran",
  preferensi_owner: "Preferensi pemilik",
  kesalahan_dihindari: "Kesalahan yang dihindari",
  pola_disetujui: "Pola yang disetujui",
  log_kerja: "Log kerja",
  catatan_owner: "Catatan pemilik",
};

function hashText(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i += 1) {
    h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  }
  return h.toString(36);
}

/** Plain-text excerpt of a markdown deliverable, for memory distillation. */
function excerpt(text: string, max = 260): string {
  const clean = text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#>*_`|-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return clean.length > max ? `${clean.slice(0, max).trimEnd()}…` : clean;
}

/**
 * Appends one memory to an employee's own store. Idempotent: identical text
 * for the same employee, or the same dedupeKey, never creates a second row.
 */
async function addMemory(
  db: Db,
  args: {
    employeeId: number;
    category: MemoryCategory;
    text: string;
    source: MemorySource;
    taskId?: number | null;
    stepId?: number | null;
    dedupeKey?: string | null;
  },
): Promise<{ id: number; created: boolean }> {
  const text = args.text.trim();
  if (args.dedupeKey) {
    const byKey = await db
      .select()
      .from(schema.employeeMemories)
      .where(eq(schema.employeeMemories.dedupeKey, args.dedupeKey))
      .limit(1);
    if (byKey[0]) return { id: byKey[0].id, created: false };
  }
  const mine = await db
    .select()
    .from(schema.employeeMemories)
    .where(eq(schema.employeeMemories.employeeId, args.employeeId));
  const identical = mine.find((m) => m.text === text);
  if (identical) return { id: identical.id, created: false };
  const inserted = await db
    .insert(schema.employeeMemories)
    .values({
      employeeId: args.employeeId,
      category: args.category,
      text,
      source: args.source,
      taskId: args.taskId ?? null,
      stepId: args.stepId ?? null,
      dedupeKey: args.dedupeKey ?? null,
    })
    .returning({ id: schema.employeeMemories.id });
  const row = inserted[0];
  if (!row) throw new Error("Gagal menyimpan memori karyawan.");
  return { id: row.id, created: true };
}

/**
 * The memories that shape this employee's next piece of work: mistakes to
 * avoid and owner preferences first, then approved patterns and lessons,
 * then recent work log — capped so the prompt stays lean.
 */
async function loadMemoriesForPrompt(db: Db, employeeId: number, cap = 12) {
  const rows = await db
    .select()
    .from(schema.employeeMemories)
    .where(eq(schema.employeeMemories.employeeId, employeeId))
    .orderBy(desc(schema.employeeMemories.id))
    .limit(80);
  const weight: Record<string, number> = {
    kesalahan_dihindari: 50,
    preferensi_owner: 48,
    catatan_owner: 44,
    pola_disetujui: 40,
    pelajaran: 30,
    log_kerja: 10,
  };
  return rows
    .map((m, i) => ({ m, score: (weight[m.category] ?? 20) - i * 0.5 }))
    .sort((a, b) => b.score - a.score)
    .slice(0, cap)
    .map((x) => x.m);
}

function memoryPromptBlock(
  empName: string,
  memories: { category: string; text: string }[],
): string {
  if (memories.length === 0) return "";
  const lines = memories.map(
    (m) =>
      `- [${MEMORY_CATEGORY_LABELS[m.category as MemoryCategory] ?? m.category}] ${m.text}`,
  );
  return `\n\nMemori & catatan belajar pribadi ${empName} (hanya milikmu — terapkan dalam pekerjaan/jawabanmu, jangan ulangi kesalahan yang tercatat, dan jangan mengarang memori di luar daftar ini):\n${lines.join("\n")}`;
}

// Seed content: jobdesc working rules + shared owner rules only. Real-history
// entries are added separately, only when the matching task/step rows exist.
const ROLE_SEED_LESSONS: Record<string, string> = {
  ceo: "Cara kerja CEO: kunci pilihan dulu (format, tujuan, CTA), delegasikan satu langkah ke satu penanggung jawab, dan biarkan langkah antara lanjut otomatis antar karyawan setelah Gas Kerjakan — rantai hanya berhenti di review akhir untuk approval pemilik, dan tidak ada posting tanpa keputusan pemilik. Review akhir adalah quality gate + Asset Gate sebelum paket dikirim.",
  peneliti:
    "Cara kerja riset: pisahkan tegas fakta, hipotesis/opini, dan klaim yang belum boleh dipakai; kalau data tren/kompetitor/bukti layanan belum tersedia, tulis terus terang belum tersedia dan jangan mengarang angka. Usulkan 3 sudut konten Reach/Relate/Revenue.",
  penulis:
    "Cara kerja naskah: hook 3 detik pertama yang menghentikan scroll, isi dengan pola Konflik–Kontras–Klimaks, tutup dengan CTA yang sudah dikunci pemilik; jangan menjanjikan hasil yang belum terbukti.",
  desainer:
    "Cara kerja desain: hierarki visual jelas dengan hook paling dominan, teks ringkas terbaca di thumbnail, kontras tinggi, margin aman 9:16, palet konsisten dengan brand; jangan memakai aset atau logo yang izinnya belum terkonfirmasi.",
  editor:
    "Cara kerja editor: storyboard satu-satu per adegan/frame dengan visual, teks layar, dan timing atau urutan pindai mata; QC wajib Asset Gate, Isaac Check, dan Send Check sebelum paket render dikirim ke pemilik.",
  caption:
    "Cara kerja caption: caption sesuai platform, cek setiap klaim terhadap brief dan bukti yang ada, hashtag yang relevan, paket posting siap salin; penjadwalan dan posting hanya setelah persetujuan pemilik.",
  security:
    "Cara kerja keamanan: patroli area parkir, dermaga, dan gerbang secara disiplin; laporkan kondisi area apa adanya ke pemilik, jangan mengarang kejadian.",
};

const SHARED_SEED_MEMORIES: { category: MemoryCategory; text: string }[] = [
  {
    category: "preferensi_owner",
    text: "Preferensi pemilik: brand BungRahman, niche AI & web untuk UMKM dan kreator, audiens UMKM/kreator di Batam/Indonesia, gaya Bahasa Indonesia santai, kanal utama TikTok @bungrahman_.",
  },
  {
    category: "preferensi_owner",
    text: "Aturan pemilik yang tidak boleh dilanggar: Gas Kerjakan di awal dan keputusan posting/pengiriman keluar tetap milik pemilik. Setelah Gas Kerjakan, semua langkah antara lanjut otomatis antar karyawan tanpa menunggu approval pemilik; satu-satunya titik berhenti approval adalah review final (OK Lanjut / Revisi / Ulangi / Tahan Dulu).",
  },
];

type SeedEmployee = {
  id: number;
  name: string;
  role: string;
  presetKey: string;
  focus: string;
  skills: string;
};

async function seedEmployeeMemories(
  db: Db,
  emp: SeedEmployee,
  includeHistory: boolean,
) {
  for (const [i, shared] of SHARED_SEED_MEMORIES.entries()) {
    await addMemory(db, {
      employeeId: emp.id,
      category: shared.category,
      text: shared.text,
      source: "seed",
      dedupeKey: `seed:${emp.id}:shared:${i}`,
    });
  }
  const lesson =
    ROLE_SEED_LESSONS[emp.presetKey] ??
    `Jobdesc saya: ${emp.role}. Fokus kerja: ${emp.focus || "-"}. Keahlian: ${emp.skills || "-"}. Kerjakan bagian saya sesuai jobdesc ini dan serahkan hasilnya ke pemilik untuk diperiksa.`;
  await addMemory(db, {
    employeeId: emp.id,
    category: "pelajaran",
    text: lesson,
    source: "seed",
    dedupeKey: `seed:${emp.id}:jobdesc`,
  });
  const motionLesson = MOTION_ROLE_LESSONS[emp.presetKey];
  if (motionLesson) {
    await addMemory(db, {
      employeeId: emp.id,
      category: "pelajaran",
      text: motionLesson,
      source: "seed",
      dedupeKey: `motion-sync-d03ab09:${emp.id}`,
    });
  }
  const landingLesson = LANDING_ROLE_LESSONS[emp.presetKey];
  if (landingLesson) {
    await addMemory(db, {
      employeeId: emp.id,
      category: "pelajaran",
      text: landingLesson,
      source: "seed",
      dedupeKey: `landing-seo-gate:${emp.id}`,
    });
  }

  if (!includeHistory) return;
  // Real history only: entries derived from task steps that actually exist.
  const steps = await db
    .select()
    .from(schema.taskSteps)
    .where(eq(schema.taskSteps.employeeId, emp.id))
    .orderBy(asc(schema.taskSteps.id));
  for (const step of steps) {
    const taskRows = await db
      .select()
      .from(schema.tasks)
      .where(eq(schema.tasks.id, step.taskId))
      .limit(1);
    const task = taskRows[0];
    if (!task) continue;
    const isSolar = task.title.toLowerCase().includes("solar panel");
    if (step.status === "selesai" && step.output) {
      let text: string;
      if (isSolar && emp.presetKey === "peneliti") {
        text = `Pola disetujui pemilik di tugas "${task.title}": riset memisahkan tegas fakta dari brief, hipotesis sudut konten, dan klaim yang belum boleh dipakai (penghematan, balik modal, harga, testimoni) karena data tren/kompetitor/bukti layanan belum tersedia; rekomendasi utamanya sudut Reach "Atap Rumahmu Cocok Buat Solar Panel? Cek Dulu 3 Hal Ini".`;
      } else if (isSolar && emp.presetKey === "penulis") {
        text = `Pola disetujui pemilik di tugas "${task.title}": hook "JANGAN PASANG DULU! Atap Rumahmu Sudah Cocok Buat Solar Panel?" + cek 3 hal (kondisi atap, bayangan, kebutuhan listrik) + pertanyaan interaksi + CTA "DM untuk Konsultasi", tanpa janji hasil yang belum terbukti.`;
      } else {
        text = `Pola disetujui pemilik pada langkah "${step.name}" tugas "${task.title}": ${excerpt(step.output)}`;
      }
      await addMemory(db, {
        employeeId: emp.id,
        category: "pola_disetujui",
        text,
        source: "seed",
        taskId: task.id,
        stepId: step.id,
        dedupeKey: `seed:history:approved:step:${step.id}`,
      });
    } else if (step.status === "menunggu_review" && step.output) {
      const text =
        isSolar && emp.presetKey === "editor"
          ? `Sudah menyerahkan langkah "${step.name}" tugas "${task.title}" (satu frame utama, overlay panel putus-putus di atap, urutan pindai hook → pertanyaan → visual atap → 3 label → caption) dan sedang menunggu review pemilik — belum disetujui.`
          : `Sudah menyerahkan langkah "${step.name}" tugas "${task.title}" dan sedang menunggu review pemilik — belum disetujui. Ringkasan hasil: ${excerpt(step.output, 180)}`;
      await addMemory(db, {
        employeeId: emp.id,
        category: "log_kerja",
        text,
        source: "seed",
        taskId: task.id,
        stepId: step.id,
        dedupeKey: `seed:history:submitted:step:${step.id}`,
      });
    }
  }
}

// /motion role lessons (skill d03ab09 sync): one per pipeline owner, so
// each employee's own brain carries their gate duties. New hires get theirs
// in seedEmployeeMemories; the existing team via syncMotionSkillOnce.
const MOTION_ROLE_LESSONS: Record<string, string> = {
  peneliti: `Sinkron /motion skill ${MOTION_SKILL_VERSION}: bagian saya Intake Kode & Riset — kunci spec kode 1-10 (yang tidak disebut pemilik = default, "gas" = semua default, kode ambigu ditanyakan bukan ditebak), rekomendasi genre bila 6A, pisahkan fakta/hipotesis/klaim belum boleh dipakai, 3 sudut Reach/Relate/Revenue. Spec ini langsung lanjut otomatis ke Gate 1 tanpa menunggu approval pemilik; belum ada produksi/render di tahap ini.`,
  penulis: `Sinkron /motion skill ${MOTION_SKILL_VERSION}: bagian saya Gate 1 Story & Naskah — paket konsep lengkap (judul, genre terkunci setelah ditetapkan di Gate 1, emosi audiens, mood, premis, konflik, naskah penuh per scene ±20-25 kata, ending, CTA penutup), struktur hook question -> rebuttal -> teaser bernomor -> satu poin per scene -> CTA, engagement kata kunci + nomor di awal dan besar di akhir, Bahasa Bayi + analogi keseharian bila 9A.`,
  desainer: `Sinkron /motion skill ${MOTION_SKILL_VERSION}: bagian saya Gate 2 Character & Presenter — Maskot Jangkar dikunci ke Master Character Reference dan tidak pernah digambar ulang (varian Muslim untuk konten religi), loop animasi presenter dipakai ulang bila terkunci dan hanya dibuat bila belum ada, status aset ditulis jujur ADA/BELUM, ilustrasi per poin flat-real transparan tanpa kotak panel yang berganti sinkron highlight kartu, contoh subtitle stiker, Isaac Check satu referensi bersih.`,
  editor: `Sinkron /motion skill ${MOTION_SKILL_VERSION}: bagian saya Gate 3 Storyboard & Asset Checklist + Gate 4 Production Spec — satu preview representatif + catatan shot tiap panel (angle · lens · light, prinsip animasi per scene, motion offset latar vs presenter ±0,3-0,5 detik), ASSET-CHECKLIST per item ADA/BELUM, realistic assets AI-generated (bukan flat hasil kode), checklist kartu melayang tanpa kotak luar + ilustrasi flat-real transparan BERBEDA per poin sinkron highlight kartu (satu gambar untuk semua poin gagal QC), background bergerak eased (Ken Burns/parallax dua lapis/sparkle/light sweep), standar transisi scene (hard cut beat narasi, slide-push tutorial, zoom-through frontal diagram, fade hanya outro, tanpa crossfade lambat), musik latar di-skip dulu, delapan animation principles di tempatnya (squash maks ±8% tidak di teks/diagram/wajah), frontal explanation zoom, SFX CC0, spec produksi per scene siap render.`,
  caption: `Sinkron /motion skill ${MOTION_SKILL_VERSION}: bagian saya Caption & Paket Posting — judul hook + keyword, deskripsi 1-3 kalimat berakhir CTA engagement yang sama dengan video, 5-10 hashtag, instruksi label info AI bila platform mewajibkan, pilihan kirim menyebut tujuan (Kirim ke Paham60Detik / Kirim ke Roblox / Jangan kirim); kantor tidak mengirim/memposting, pemilik yang memilih.`,
  ceo: `Sinkron /motion skill ${MOTION_SKILL_VERSION}: bagian saya Review Akhir CEO — Kunci Gate 5 QC — verifikasi Gate 1-4 berurutan selesai otomatis antar karyawan dan spec kode dipatuhi; review saya ini satu-satunya titik approval pemilik, blocker ASSET-CHECKLIST disebut apa adanya, checklist Gate 5 diterapkan ke file video jadi (termasuk layout checklist tanpa kotak, ilustrasi berbeda per poin, standar transisi, dan tanpa musik latar); video hanya siap bila Gate 5 lolos semua poin, gagal = perlu revisi, dan belum ada yang diposting/dikirim tanpa keputusan pemilik.`,
};

/**
 * One-time /motion skill sync for the existing team (owner order
 * 2026-12-13, /motion only): appends the synced gate duty to each pipeline
 * owner's skills line and seeds their /motion lesson memory. Skips an
 * employee who already carries a /motion d03ab09 memory (the owner may
 * have synced notes manually first) so nothing is duplicated. Runs once
 * per skill version via its own settings flag, so a newer sync appends
 * fresh lessons without touching the previous version's memories.
 */
async function syncMotionSkillOnce(db: Db) {
  const flag = await db
    .select()
    .from(schema.settings)
    .where(eq(schema.settings.key, "motion_sync_d03ab09_v1"))
    .limit(1);
  if (flag.length > 0) return;
  const emps = await db
    .select()
    .from(schema.employees)
    .orderBy(asc(schema.employees.id));
  for (const emp of emps) {
    const lesson = MOTION_ROLE_LESSONS[emp.presetKey];
    if (!lesson) continue;
    if (!emp.skills.includes("d03ab09")) {
      // Append only — never overwrite skills the owner may have edited.
      await db
        .update(schema.employees)
        .set({
          skills: `${emp.skills} • /motion tersinkron skill ${MOTION_SKILL_VERSION} (Gate 1-5 + QC)`,
        })
        .where(eq(schema.employees.id, emp.id));
    }
    const mine = await db
      .select()
      .from(schema.employeeMemories)
      .where(eq(schema.employeeMemories.employeeId, emp.id));
    const alreadySynced = mine.some(
      (m) => m.text.includes("/motion") && m.text.includes("d03ab09"),
    );
    if (!alreadySynced) {
      await addMemory(db, {
        employeeId: emp.id,
        category: "pelajaran",
        text: lesson,
        source: "seed",
        dedupeKey: `motion-sync-d03ab09:${emp.id}`,
      });
    }
  }
  await db
    .insert(schema.settings)
    .values({ key: "motion_sync_d03ab09_v1", value: "done" })
    .onConflictDoNothing();
}

// Landing page SEO gate + client-document lessons (owner orders
// 2026-12-13: fix the office SEO standard after the car-rental audit, and
// accept client document uploads — compro PDF / product images — as the
// source of truth). One lesson per landing-pipeline owner so each
// employee's own brain carries their gate duties; new hires get theirs in
// seedEmployeeMemories, the existing team via syncLandingSeoOnce.
const LANDING_ROLE_LESSONS: Record<string, string> = {
  peneliti:
    "Standar landing page + gerbang QC SEO kantor (2026-12-13): bagian saya riset intent pencarian lokal (layanan + kota), keyword utama/turunan, dan INVENTARIS DATA BISNIS — pisahkan tegas data asli yang tersedia (dari brief dan dokumen client yang diunggah pemilik: company profile PDF/gambar produk adalah sumber kebenaran nama bisnis, kota, alamat, WhatsApp, jam operasional, layanan, harga) dari data yang belum tersedia. Data yang belum ada ditulis terus terang dan jadi placeholder terlabel ([KOTA], [NAMA RENTAL], harga final, domain) — jangan pernah mengarang alamat/telepon/harga/rating. Inventaris ini menentukan isi JSON-LD LocalBusiness/FAQPage dan apakah produk nanti lolos bersyarat (perlu data) atau siap.",
  penulis:
    "Standar landing page + gerbang QC SEO kantor (2026-12-13): bagian saya copy final per section (satu H1 layanan+kota, subheadline, CTA tunggal, layanan, keunggulan jujur, cara kerja, FAQ nyata, CTA penutup). FAQ yang saya tulis adalah bahan JSON-LD FAQPage wajib, jadi pertanyaan-jawabannya harus sama persis dengan yang tampil di halaman. Placeholder data bisnis terlabel ([KOTA], [NAMA RENTAL], [HARGA FINAL...]) dipakai konsisten persis sama di copy dan schema; data dari dokumen client yang diunggah (compro PDF/gambar) menggantikan placeholder dan ditandai sumbernya — jangan mengarang data di luar dokumen/brief.",
  desainer:
    "Standar landing page + gerbang QC SEO kantor (2026-12-13): bagian saya arah gaya hibrida (design system BungRahman + riset referensi niche tercatat) termasuk merencanakan aset visual yang lolos gerbang SEO: slot gambar anti-CLS berlabel dengan alt text deskriptif di semua img, gambar produk/logo dari dokumen client (termasuk gambar hasil ekstrak PDF compro) dipakai menggantikan slot placeholder dengan label sumber client, dan rencana og:image/twitter:image 1200x630 (foto asli client bila ada; placeholder terlabel domain contoh bila belum, tag-nya tetap wajib). Hierarki satu H1 tidak boleh rusak oleh desain.",
  caption:
    "Standar landing page + gerbang QC SEO kantor (2026-12-13): bagian saya paket SEO final — title tag, meta description, keyword lokal, canonical, Open Graph + Twitter card LENGKAP termasuk og:image dan twitter:image wajib (placeholder terlabel domain contoh boleh selama foto/domain asli belum ada, dicatat di checklist), dan rencana JSON-LD WAJIB LocalBusiness atau subtype sesuai niche (mis. AutoRental untuk rental mobil) + FAQPage, ditambah Service/Offer bila relevan — Service+Offer saja TIDAK cukup. Isi schema dari data asli brief/dokumen client; yang belum ada placeholder terlabel sama seperti konten atau field dihilangkan + dicatat; aggregateRating/review hanya dari data asli, tidak pernah dikarang.",
  ceo:
    "Standar landing page + gerbang QC SEO kantor (2026-12-13): bagian saya Review Akhir CEO — cek model hibrida + sumber referensi, paket animasi wajib, dan GERBANG QC SEO server-side poin per poin (tepat 1 H1, title, meta description, canonical, og:title/description/image, twitter:card + twitter:image, JSON-LD LocalBusiness/subtype, JSON-LD FAQPage, alt text semua img, viewport, struktur semantik/slot anti-CLS/checklist/CTA sticky): satu poin hilang = perlu revisi dengan poin kurangnya disebut, tidak pernah dinyatakan siap. Placeholder data bisnis yang masih ada ([KOTA], [NAMA RENTAL], harga, domain contoh, slot gambar, nomor WhatsApp) membuat produk berstatus lolos bersyarat/perlu data — BUKAN siap publish — dan checklist sebelum publish wajib menyebutnya satu per satu. Data dari dokumen client yang diunggah adalah sumber kebenaran untuk mengisi placeholder dan JSON-LD.",
};

/**
 * One-time landing SEO gate sync for the existing team (owner order
 * 2026-12-13): appends the gate duty to each landing-pipeline owner's
 * skills line and seeds their landing lesson memory. Skips an employee
 * who already carries a gerbang-SEO LocalBusiness memory so nothing is
 * duplicated. Runs once via its own settings flag.
 */
async function syncLandingSeoOnce(db: Db) {
  const flag = await db
    .select()
    .from(schema.settings)
    .where(eq(schema.settings.key, "landing_seo_gate_v1"))
    .limit(1);
  if (flag.length > 0) return;
  const emps = await db
    .select()
    .from(schema.employees)
    .orderBy(asc(schema.employees.id));
  for (const emp of emps) {
    const lesson = LANDING_ROLE_LESSONS[emp.presetKey];
    if (!lesson) continue;
    if (!emp.skills.includes("gerbang QC SEO")) {
      // Append only — never overwrite skills the owner may have edited.
      await db
        .update(schema.employees)
        .set({
          skills: `${emp.skills} • gerbang QC SEO landing page (LocalBusiness+FAQPage JSON-LD, og:image/twitter:image, dokumen client sumber data, placeholder = lolos bersyarat)`,
        })
        .where(eq(schema.employees.id, emp.id));
    }
    const mine = await db
      .select()
      .from(schema.employeeMemories)
      .where(eq(schema.employeeMemories.employeeId, emp.id));
    const alreadySynced = mine.some(
      (m) => m.text.includes("gerbang QC SEO") && m.text.includes("LocalBusiness"),
    );
    if (!alreadySynced) {
      await addMemory(db, {
        employeeId: emp.id,
        category: "pelajaran",
        text: lesson,
        source: "seed",
        dedupeKey: `landing-seo-gate:${emp.id}`,
      });
    }
  }
  await db
    .insert(schema.settings)
    .values({ key: "landing_seo_gate_v1", value: "done" })
    .onConflictDoNothing();
}

/** One-time seed for the existing team; new hires are seeded in addEmployee. */
async function seedMemoriesOnce(db: Db) {
  const flag = await db
    .select()
    .from(schema.settings)
    .where(eq(schema.settings.key, "memory_seed_v1"))
    .limit(1);
  if (flag.length > 0) return;
  const emps = await db
    .select()
    .from(schema.employees)
    .orderBy(asc(schema.employees.id));
  for (const emp of emps) {
    await seedEmployeeMemories(db, emp, true);
  }
  await db
    .insert(schema.settings)
    .values({ key: "memory_seed_v1", value: "done" })
    .onConflictDoNothing();
}

/**
 * One-time owner-rule update (2026-12-13: "auto antar karyawan, berhenti
 * di final aja"): appends the new approval rule to every existing
 * employee's own memory so it supersedes the old per-step-approval seed
 * memories already in their brains. New hires get the updated seed text
 * directly. Runs once via its own settings flag; dedupeKey makes the
 * append itself idempotent.
 */
async function syncAutoFlowOnce(db: Db) {
  const flag = await db
    .select()
    .from(schema.settings)
    .where(eq(schema.settings.key, "auto_flow_final_only_v1"))
    .limit(1);
  if (flag.length > 0) return;
  const emps = await db
    .select()
    .from(schema.employees)
    .orderBy(asc(schema.employees.id));
  for (const emp of emps) {
    await addMemory(db, {
      employeeId: emp.id,
      category: "preferensi_owner",
      text: "Aturan pemilik terbaru 2026-12-13 (MENGGANTIKAN aturan approval tiap langkah): setelah pemilik ketuk Gas Kerjakan, semua langkah antara lanjut otomatis antar karyawan tanpa menunggu approval pemilik — termasuk intake/Gate 1-4 /motion dan langkah visual landing page. Satu-satunya titik berhenti untuk approval pemilik adalah review final. Gas Kerjakan di awal dan keputusan posting/kirim tetap milik pemilik; tidak ada posting atau pengiriman keluar tanpa keputusan pemilik.",
      source: "owner",
      dedupeKey: `auto-flow-final-only:${emp.id}`,
    });
  }
  await db
    .insert(schema.settings)
    .values({ key: "auto_flow_final_only_v1", value: "done" })
    .onConflictDoNothing();
}

// ---------------------------------------------------------------------------
// Response shapes
// ---------------------------------------------------------------------------

const memoryOut = z.object({
  id: z.number(),
  category: z.string(),
  text: z.string(),
  source: z.string(),
  taskId: z.number().nullable(),
  createdAt: z.string(),
});

const employeeOut = z.object({
  id: z.number(),
  name: z.string(),
  role: z.string(),
  presetKey: z.string(),
  focus: z.string(),
  traits: z.string(),
  catchphrase: z.string(),
  skills: z.string(),
  muslim: z.boolean(),
  zone: z.string(),
  bedNumber: z.number().nullable(),
  color: z.string(),
  status: z.string(),
  currentTaskId: z.number().nullable(),
  memoryCount: z.number(),
  memoryCounts: z.record(z.string(), z.number()),
  latestMemories: z.array(memoryOut),
});

const stepOut = z.object({
  id: z.number(),
  stepIndex: z.number(),
  name: z.string(),
  employeeId: z.number().nullable(),
  employeeName: z.string().nullable(),
  status: z.string(),
  output: z.string().nullable(),
});

const productQcOut = z.object({
  status: z.string(),
  attempts: z.number(),
  checkedAt: z.string().nullable(),
  checklist: z.array(z.string()),
  items: z.array(
    z.object({
      label: z.string(),
      pass: z.boolean(),
      note: z.string(),
    }),
  ),
  failed: z.array(z.string()),
  // Landing pages only: business-data placeholders still waiting for real
  // data (status lolos_bersyarat until the owner supplies them).
  placeholders: z.array(z.string()),
});

const attachmentOut = z.object({
  id: z.number(),
  fileName: z.string(),
  contentType: z.string(),
  sizeBytes: z.number(),
  kind: z.string(),
  sourceAttachmentId: z.number().nullable(),
  url: z.string().nullable(),
  extractedChars: z.number(),
  textPreview: z.string().nullable(),
  pageCount: z.number().nullable(),
  createdAt: z.string(),
});

const taskOut = z.object({
  id: z.number(),
  title: z.string(),
  brief: z.string(),
  format: z.string(),
  goal: z.string(),
  videoModel: z.string(),
  cta: z.string(),
  status: z.string(),
  currentStep: z.number(),
  packageJson: z.string().nullable(),
  productStatus: z.string(),
  productKind: z.string().nullable(),
  productUrl: z.string().nullable(),
  productContentType: z.string().nullable(),
  productTitle: z.string().nullable(),
  productKeywords: z.string().nullable(),
  productDescription: z.string().nullable(),
  productError: z.string().nullable(),
  productAt: z.string().nullable(),
  productRevisionNote: z.string().nullable(),
  productQc: productQcOut.nullable(),
  createdAt: z.string(),
  steps: z.array(stepOut),
  attachments: z.array(attachmentOut),
});

const messageOut = z.object({
  id: z.number(),
  sender: z.string(),
  employeeId: z.number().nullable(),
  employeeName: z.string().nullable(),
  employeeColor: z.string().nullable(),
  text: z.string(),
  taskId: z.number().nullable(),
  createdAt: z.string(),
});

const stateResponse = z.object({
  employees: z.array(employeeOut),
  tasks: z.array(taskOut),
  messages: z.array(messageOut),
  settings: z.record(z.string(), z.string()),
  presets: z.array(
    z.object({
      key: z.string(),
      role: z.string(),
      focus: z.string(),
      traits: z.string(),
      catchphrase: z.string(),
      skills: z.string(),
      zone: z.string(),
      color: z.string(),
    }),
  ),
  videoModels: z.array(z.string()),
});

// ---------------------------------------------------------------------------
// Finished-product production (owner's rule: output kantor = produk jadi)
// ---------------------------------------------------------------------------
//
// Right after the final owner approval, the office produces the actual
// product bundle: gambar final (generated image), video final (generated
// by a background agent that saves the file back via saveProductVideo), or
// ready-to-post text — always together with judul + keyword + deskripsi/
// caption siap pakai. The .txt content package stays alongside it.
// Production failure never rolls back the approval: the task stays selesai
// with productStatus "gagal" and the owner can retry from the task card.

async function loadSettingsMap(db: Db): Promise<Record<string, string>> {
  const rows = await db.select().from(schema.settings);
  const settings: Record<string, string> = { ...DEFAULT_SETTINGS };
  for (const row of rows) {
    if (row.key !== "memory_seed_v1" && row.key !== "motion_sync_d7fadd8_v1" && row.key !== "motion_sync_d03ab09_v1" && row.key !== "auto_flow_final_only_v1" && row.key !== "landing_seo_gate_v1" && !row.key.startsWith("step_claim_"))
        settings[row.key] = row.value;
  }
  return settings;
}

// ---------------------------------------------------------------------------
// Landing page SEO QC gate (owner order 2026-12-13, after auditing the
// car-rental landing page produk-jadi-2.html: basic SEO structure was
// right, but the JSON-LD was only Service+Offer — no LocalBusiness, no
// FAQPage — and og:image was missing, although both are mandatory in the
// office landing standard). The gate below runs server-side in
// saveProductLanding BEFORE any "siap" status: one missing point marks
// the product "perlu_revisi" with the failed points named. Business-data
// placeholders ([KOTA], [NAMA RENTAL], final prices, placeholder
// canonical/og:image domain, placeholder image slots, placeholder
// WhatsApp number) may stay while real data has not been supplied, but
// then the product is "lolos_bersyarat" (passed conditionally / needs
// data) — never declared publish-ready — and the placeholders are listed
// for the pre-publish checklist. Invented address/phone/rating is never
// acceptable; placeholders must be labelled exactly as in the content.
// ---------------------------------------------------------------------------

const LANDING_SEO_QC_CHECKLIST = [
  "Tepat 1 H1",
  "Title tag terisi",
  "Meta description terisi",
  "Canonical terisi",
  "og:title terisi",
  "og:description terisi",
  "og:image terisi (placeholder terlabel domain contoh boleh, tag wajib ada)",
  "twitter:card terisi",
  "twitter:image terisi (placeholder terlabel domain contoh boleh, tag wajib ada)",
  "JSON-LD LocalBusiness atau subtype sesuai niche (mis. AutoRental)",
  "JSON-LD FAQPage dengan minimal 1 pertanyaan",
  "Alt text deskriptif di semua img",
  "Viewport width=device-width",
  "Doctype HTML",
  "Struktur semantik header/main/footer",
  "FAQ details/summary",
  "Slot gambar anti-CLS (aspect-ratio + minimal 2 gambar/slot)",
  "Gambar responsif srcset/sizes + loading lazy di bawah fold + fetchpriority hero",
  "Checklist sebelum publish di komentar HTML",
  "CTA WhatsApp sticky mobile",
];

// schema.org LocalBusiness subtypes accepted by the gate (the niche picks
// the subtype — AutoRental for car rental — instead of plain LocalBusiness).
const LOCAL_BUSINESS_TYPES = new Set([
  "LocalBusiness", "AnimalShelter", "ArchiveOrganization", "AutomotiveBusiness",
  "AutoBodyShop", "AutoDealer", "AutoPartsStore", "AutoRental", "AutoRepair",
  "AutoWash", "GasStation", "MotorcycleDealer", "MotorcycleRepair",
  "ChildCare", "Dentist", "DryCleaningOrLaundry", "EmergencyService",
  "EmploymentAgency", "EntertainmentBusiness", "AdultEntertainment",
  "AmusementPark", "ArtGallery", "Casino", "ComedyClub", "MovieTheater",
  "NightClub", "FinancialService", "AccountingService", "AutomatedTeller",
  "BankOrCreditUnion", "InsuranceAgency", "FoodEstablishment", "Bakery",
  "BarOrPub", "Brewery", "CafeOrCoffeeShop", "Distillery", "FastFoodRestaurant",
  "IceCreamShop", "Restaurant", "Winery", "GovernmentOffice", "PostOffice",
  "HealthAndBeautyBusiness", "BeautySalon", "DaySpa", "HairSalon",
  "HealthClub", "NailSalon", "TattooParlor", "HomeAndConstructionBusiness",
  "Electrician", "GeneralContractor", "HVACBusiness", "HousePainter",
  "Locksmith", "MovingCompany", "Plumber", "RoofingContractor", "InternetCafe",
  "LegalService", "Attorney", "Notary", "Library", "LodgingBusiness",
  "BedAndBreakfast", "Campground", "Hostel", "Hotel", "Motel", "Resort",
  "SkiResort", "MedicalBusiness", "CommunityHealth", "Dentist", "Dermatology",
  "DietNutrition", "Emergency", "Geriatric", "Gynecologic", "MedicalClinic",
  "Midwifery", "Nursing", "Obstetric", "Oncologic", "Optician", "Optometric",
  "Otolaryngologic", "Pediatric", "Pharmacy", "Physician", "Physiotherapy",
  "PlasticSurgery", "Podiatric", "PrimaryCare", "Psychiatric", "PublicHealth",
  "ProfessionalService", "RadioStation", "RealEstateAgent", "RecyclingCenter",
  "SelfStorage", "ShoppingCenter", "SportsActivityLocation", "BowlingAlley",
  "ExerciseGym", "GolfCourse", "HealthClub", "PublicSwimmingPool", "SkiResort",
  "SportsClub", "StadiumOrArena", "TennisComplex", "Store", "BikeStore",
  "BookStore", "ClothingStore", "ComputerStore", "ConvenienceStore",
  "DepartmentStore", "ElectronicsStore", "Florist", "FurnitureStore",
  "GardenStore", "GroceryStore", "HardwareStore", "HobbyShop", "HomeGoodsStore",
  "JewelryStore", "LiquorStore", "MensClothingStore", "MobilePhoneStore",
  "MovieRentalStore", "MusicStore", "OfficeEquipmentStore", "OutletStore",
  "PawnShop", "PetStore", "ShoeStore", "SportingGoodsStore", "TireShop",
  "ToyStore", "WholesaleStore", "TelevisionStation", "TouristInformationCenter",
  "TravelAgency",
]);

type LandingSeoAudit = {
  items: { label: string; pass: boolean; note: string }[];
  failed: string[];
  placeholders: string[];
};

function metaContent(html: string, key: string): string | null {
  const tags = html.match(/<meta\b[^>]*>/gi) ?? [];
  for (const tag of tags) {
    const id = tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1];
    if (id?.toLowerCase() === key) {
      return tag.match(/\bcontent\s*=\s*["']([^"']*)["']/i)?.[1]?.trim() ?? "";
    }
  }
  return null;
}

/** Audits a landing page HTML file against the office SEO QC gate. */
function auditLandingHtml(raw: string): LandingSeoAudit {
  const html = raw.trim();
  const h1Count = (html.match(/<h1[\s>]/gi) ?? []).length;
  const title = html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]?.trim() ?? "";
  const description = metaContent(html, "description") ?? "";
  const canonical =
    html
      .match(/<link\b[^>]*\brel\s*=\s*["']canonical["'][^>]*>/i)?.[0]
      ?.match(/\bhref\s*=\s*["']([^"']*)["']/i)?.[1]
      ?.trim() ?? "";
  const ogTitle = metaContent(html, "og:title") ?? "";
  const ogDescription = metaContent(html, "og:description") ?? "";
  const ogImage = metaContent(html, "og:image") ?? "";
  const twitterCard = metaContent(html, "twitter:card") ?? "";
  const twitterImage = metaContent(html, "twitter:image") ?? "";
  const viewport = metaContent(html, "viewport") ?? "";

  // JSON-LD: collect every @type (incl. @graph / arrays) and count FAQ
  // questions, so Service+Offer alone can never pass as LocalBusiness+FAQ.
  const jsonLdTypes: string[] = [];
  let faqQuestions = 0;
  const collectTypes = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const child of node) collectTypes(child);
      return;
    }
    if (!node || typeof node !== "object") return;
    const record = node as Record<string, unknown>;
    const typeValue = record["@type"];
    const types = (
      Array.isArray(typeValue) ? typeValue : [typeValue]
    ).filter((t): t is string => typeof t === "string");
    jsonLdTypes.push(...types);
    if (types.includes("FAQPage")) {
      const mainEntity = record["mainEntity"];
      if (Array.isArray(mainEntity)) faqQuestions += mainEntity.length;
      else if (mainEntity && typeof mainEntity === "object") faqQuestions += 1;
    }
    for (const value of Object.values(record)) collectTypes(value);
  };
  const jsonLdBlocks =
    html.match(
      /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
    ) ?? [];
  for (const block of jsonLdBlocks) {
    const body = block.replace(/^<script\b[^>]*>/i, "").replace(/<\/script>$/i, "");
    try {
      collectTypes(JSON.parse(body) as unknown);
    } catch {
      // Unparseable JSON-LD counts as missing — the points below fail.
    }
  }
  const localBusinessType = jsonLdTypes.find((t) => LOCAL_BUSINESS_TYPES.has(t));

  const imgTags = html.match(/<img\b[^>]*>/gi) ?? [];
  const imgsWithAlt = imgTags.filter((tag) =>
    /\balt\s*=\s*["'][^"']+["']/i.test(tag),
  ).length;
  const placeholderSlots = [
    ...new Set(
      [...html.matchAll(/data-placeholder\s*=\s*["']([^"']+)["']/gi)].map(
        (m) => m[1] ?? "",
      ),
    ),
  ].filter(Boolean);

  const results: [boolean, string][] = [
    [h1Count === 1, `terdeteksi ${h1Count} H1`],
    [title.length > 0, title ? `"${title.slice(0, 80)}"` : "title kosong/tidak ada"],
    [
      description.length > 0,
      description ? `${description.length} karakter` : "meta description kosong/tidak ada",
    ],
    [canonical.length > 0, canonical || "canonical kosong/tidak ada"],
    [ogTitle.length > 0, ogTitle ? "ada" : "og:title kosong/tidak ada"],
    [
      ogDescription.length > 0,
      ogDescription ? "ada" : "og:description kosong/tidak ada",
    ],
    [ogImage.length > 0, ogImage || "og:image kosong/tidak ada"],
    [twitterCard.length > 0, twitterCard || "twitter:card kosong/tidak ada"],
    [twitterImage.length > 0, twitterImage || "twitter:image kosong/tidak ada"],
    [
      !!localBusinessType,
      localBusinessType
        ? `@type ${localBusinessType}`
        : `JSON-LD terdeteksi: ${[...new Set(jsonLdTypes)].join(", ") || "tidak ada"} — belum ada LocalBusiness/subtype`,
    ],
    [
      faqQuestions >= 1,
      faqQuestions >= 1
        ? `${faqQuestions} pertanyaan di FAQPage`
        : "JSON-LD FAQPage tidak ada/kosong",
    ],
    [
      imgTags.length > 0 && imgsWithAlt === imgTags.length,
      `${imgsWithAlt}/${imgTags.length} img punya alt text`,
    ],
    [
      /width\s*=\s*device-width/i.test(viewport),
      viewport || "viewport tidak ada",
    ],
    [/^<!doctype html>/i.test(html), ""],
    [
      /<header[\s>]/i.test(html) && /<main[\s>]/i.test(html) && /<footer[\s>]/i.test(html),
      "",
    ],
    [/<details[\s>]/i.test(html) && /<summary[\s>]/i.test(html), ""],
    [
      /aspect-ratio/i.test(html) && imgTags.length >= 2,
      `${imgTags.length} gambar/slot, aspect-ratio ${/aspect-ratio/i.test(html) ? "ada" : "tidak ada"}`,
    ],
    [
      /srcset=/i.test(html) &&
        /sizes=/i.test(html) &&
        /loading\s*=\s*["']lazy["']/i.test(html) &&
        /fetchpriority\s*=\s*["']high["']/i.test(html),
      "",
    ],
    [/CHECKLIST SEBELUM PUBLISH/i.test(html), ""],
    [/cta-wa-sticky/i.test(html), ""],
  ];
  const items = LANDING_SEO_QC_CHECKLIST.map((label, i) => ({
    label,
    pass: results[i]?.[0] ?? false,
    note: results[i]?.[1] ?? "",
  }));
  const failed = items.filter((item) => !item.pass).map((item) => item.label);

  // Business-data placeholders still waiting for real data: labelled
  // bracket tokens ([KOTA], [NAMA RENTAL], [HARGA FINAL PER MODEL],
  // [Ganti dengan nomor WhatsApp bisnis]), placeholder example domains
  // (canonical/og:image), and placeholder image slots. Their presence
  // downgrades a passing page to "lolos bersyarat", never "siap publish".
  const placeholders: string[] = [];
  const bracketTokens = [
    ...new Set(
      [...html.matchAll(/\[(?:[A-Z][A-Z0-9_ ]{2,60}|Ganti[^\]]{1,80})\]/g)].map(
        (m) => m[0],
      ),
    ),
  ];
  placeholders.push(...bracketTokens.slice(0, 10));
  if (/domain-bisnis-anda\.com|example\.(?:com|org|net)|domain-anda|nama-domain/i.test(html)) {
    placeholders.push("domain contoh (canonical/og:image) — ganti domain asli");
  }
  if (placeholderSlots.length > 0) {
    placeholders.push(
      `slot gambar placeholder (${placeholderSlots.join(", ")}) — ganti foto/aset asli berlisensi`,
    );
  }

  return { items, failed, placeholders: placeholders.slice(0, 14) };
}

// Injects the office safeguard layer into a produced landing page so the
// guarantees hold even if the generated CSS drifts (the SEO QC gate above
// decides the product status; this only adds the safeguard layer):
// - mobile: no horizontal scroll, >=16px body, >=44px touch targets,
//   responsive media, sticky WhatsApp CTA on phones 360-430px without
//   covering the footer;
// - the owner's mandatory animation package (approved on the solar-panel
//   landing test): hover on CTA/cards/links + focus/active states, reveal
//   on scroll with per-group stagger, staged hero entrance, FAQ and
//   sticky-WhatsApp micro-interactions, header shadow on scroll. Only
//   transform/opacity animate, 180-560ms; prefers-reduced-motion disables
//   animation/transition/hover transforms; the hidden reveal/hero start
//   states are added by the injected script only, so with no JavaScript
//   every element stays visible (SEO/mobile/skeleton untouched).
// Status is decided by auditLandingHtml in saveProductLanding, not here.
function finalizeLandingHtml(raw: string): string {
  let html = raw.trim();
  // Already finalized once (e.g. a downloaded file saved back): the
  // safeguard layer is present, do not inject it twice.
  if (html.includes("data-kantor-animasi")) return html;
  const safeguardCss = `<style data-kantor-safeguard>
html,body{overflow-x:clip}body{font-size:16px;line-height:1.6}img,svg,video{max-width:100%}img{height:auto}.img-slot img{height:100%}a,button,summary{min-height:44px}.cta-wa-sticky{display:none}@media (max-width:640px){body{padding-bottom:76px}.cta-wa-sticky{display:flex;position:fixed;left:12px;right:12px;bottom:12px;z-index:50;align-items:center;justify-content:center;min-height:52px;border-radius:999px;background:#128c4a;color:#fff;font-weight:700;text-decoration:none;box-shadow:0 8px 24px rgba(0,0,0,.25)}}
/* Paket animasi wajib kantor: hanya transform/opacity, 180-560ms. */
:root{--kantor-ease:cubic-bezier(.22,.61,.36,1)}
a,button,summary{transition:transform 180ms var(--kantor-ease),opacity 180ms var(--kantor-ease)}
.card,[class*="-card"],[class*="card-"],details,.img-slot{transition:transform 320ms var(--kantor-ease),opacity 320ms var(--kantor-ease)}
:focus-visible{outline:3px solid #f26b1d;outline-offset:3px}
a:active{opacity:.85}
button:active,.cta:active,[class*="cta-"]:active,[class*="-cta"]:active,[class*="btn"]:active,.button:active{transform:scale(.98)}
@media (hover:hover) and (pointer:fine){
a:hover{opacity:.88}
button:hover,.cta:hover,[class*="cta-"]:hover,[class*="-cta"]:hover,[class*="btn"]:hover,.button:hover{opacity:1;transform:translateY(-2px)}
.card:hover,[class*="-card"]:hover,[class*="card-"]:hover,.img-slot:hover{transform:translateY(-4px)}
details:hover{transform:translateY(-2px)}
summary:hover{transform:translateX(2px)}
}
header.kantor-scrolled{box-shadow:0 10px 30px rgba(23,37,43,.16)}
.kantor-hero-item{animation:kantor-hero-in 560ms var(--kantor-ease) backwards;animation-delay:var(--kantor-hero-delay,0ms)}
@keyframes kantor-hero-in{from{opacity:0;transform:translateY(22px)}to{opacity:1;transform:translateY(0)}}
html.kantor-js-anim .kantor-reveal{opacity:0;transform:translateY(24px);transition:opacity 560ms var(--kantor-ease),transform 560ms var(--kantor-ease);transition-delay:var(--kantor-reveal-delay,0ms)}
html.kantor-js-anim .kantor-reveal.kantor-in{opacity:1;transform:translateY(0)}
@media (hover:hover) and (pointer:fine){
html.kantor-js-anim .card.kantor-reveal.kantor-in:hover,html.kantor-js-anim [class*="-card"].kantor-reveal.kantor-in:hover,html.kantor-js-anim [class*="card-"].kantor-reveal.kantor-in:hover,html.kantor-js-anim .img-slot.kantor-reveal.kantor-in:hover{transform:translateY(-4px)}
html.kantor-js-anim details.kantor-reveal.kantor-in:hover{transform:translateY(-2px)}
}
details[open]>*:not(summary){animation:kantor-faq-in 320ms var(--kantor-ease) backwards}
@keyframes kantor-faq-in{from{opacity:0;transform:translateY(-6px)}to{opacity:1;transform:translateY(0)}}
.cta-wa-sticky{animation:kantor-sticky-in 560ms var(--kantor-ease) 360ms backwards}
@keyframes kantor-sticky-in{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:translateY(0)}}
@media (prefers-reduced-motion:reduce){
html{scroll-behavior:auto}
*,*::before,*::after{animation:none!important;transition:none!important}
html.kantor-js-anim .kantor-reveal{opacity:1;transform:none}
a:hover,button:hover,.cta:hover,[class*="cta-"]:hover,[class*="-cta"]:hover,[class*="btn"]:hover,.button:hover,.card:hover,[class*="-card"]:hover,[class*="card-"]:hover,.img-slot:hover,details:hover,summary:hover{transform:none}
}
</style>`;
  const safeguardJs = `<script data-kantor-animasi>
/* Paket animasi wajib kantor (progressive enhancement): reveal on scroll
   stagger, hero bertahap, bayangan header. Tanpa JS ini semua konten
   tetap terlihat; prefers-reduced-motion mematikan animasinya. */
(function(){
var root=document.documentElement;
if(root.getAttribute("data-kantor-animasi"))return;
root.setAttribute("data-kantor-animasi","1");
var reduce=!!(window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches);
var header=document.querySelector("[data-header],header.site,header");
if(header){
var onScroll=function(){header.classList.toggle("kantor-scrolled",window.scrollY>8);};
window.addEventListener("scroll",onScroll,{passive:true});
onScroll();
}
if(reduce||!("IntersectionObserver" in window))return;
var hero=document.querySelector("[data-hero],.hero,main>section,main section");
if(hero){
var items=Array.prototype.slice.call(hero.children);
if(items.length===1&&items[0].children.length>1)items=Array.prototype.slice.call(items[0].children);
items.slice(0,8).forEach(function(el,i){
el.classList.add("kantor-hero-item");
el.style.setProperty("--kantor-hero-delay",(i*90)+"ms");
});
}
var els=Array.prototype.slice.call(document.querySelectorAll("[data-reveal]"));
els=els.filter(function(el){return !(hero&&hero.contains(el))&&!el.classList.contains("cta-wa-sticky");});
if(!els.length){
document.querySelectorAll("main section").forEach(function(sec){
if(sec===hero)return;
Array.prototype.forEach.call(sec.children,function(el){els.push(el);});
});
}
els=els.filter(function(el,i){return !els.some(function(other,j){return j!==i&&other.contains(el);});});
els.forEach(function(el){
var sibs=els.filter(function(o){return o.parentElement===el.parentElement;});
var delay=Math.min(sibs.indexOf(el),5)*90;
el.style.setProperty("--kantor-reveal-delay",delay+"ms");
el.setAttribute("data-kantor-reveal-delay",String(delay));
el.classList.add("kantor-reveal");
});
root.classList.add("kantor-js-anim");
var io=new IntersectionObserver(function(entries){
entries.forEach(function(entry){
if(!entry.isIntersecting)return;
var el=entry.target;
io.unobserve(el);
el.classList.add("kantor-in");
var delay=parseInt(el.getAttribute("data-kantor-reveal-delay")||"0",10);
setTimeout(function(){
el.classList.remove("kantor-reveal");
el.classList.remove("kantor-in");
el.style.removeProperty("--kantor-reveal-delay");
el.removeAttribute("data-kantor-reveal-delay");
},620+delay);
});
},{threshold:0});
els.forEach(function(el){io.observe(el);});
})();
</script>`;
  html = /<\/head>/i.test(html)
    ? html.replace(/<\/head>/i, `${safeguardCss}</head>`)
    : html.replace(/(<body[^>]*>)/i, `$1${safeguardCss}`);
  html = /<\/body>/i.test(html)
    ? html.replace(/<\/body>/i, `${safeguardJs}</body>`)
    : `${html}${safeguardJs}`;
  return html;
}

// ---------------------------------------------------------------------------
// Owner revision notes -> image prompt (highest priority) + visual QC gate
// ---------------------------------------------------------------------------
//
// Two failed solar-panel revision rounds traced to one root cause: the image
// generator kept following the old storyboard concept (dashed panel overlay
// + big tree shadow) because the owner's revision notes, stored in the
// visual employees' memories, never reached the production prompt. The
// production engine now (1) injects the newest owner revision notes
// (catatan_owner + kesalahan_dihindari from the visual/design employees)
// into the image prompt as the highest-priority instruction that overrides
// the storyboard, including its explicit bans; (2) accepts an optional
// owner revision note on produceProduct (task-card field) passed verbatim
// into the prompt; and (3) gates the "siap" status behind a visual QC
// checklist derived from those notes — the production agent must look at
// the generated image, score every checklist point, regenerate at most
// twice on failure, and the server only grants "siap" when every point
// passes, otherwise the product is marked "perlu_revisi" with the failed
// points listed.
//
// Owner verdict on that first gated run ("Gambar AI Generated lah, masak
// gambar gini"): the image passed every technical point but looked like
// flat clip-art — the composition prompt itself asked for "flat vector
// bersih" and plain fills, so the generator obeyed. The rich-illustration
// fix that followed was rejected too ("masih animasi"); the owner then
// locked the final style as PHOTOREALISTIC, like a real camera photo
// ("Fotorealistik, kayak foto asli", 2026-12-13): a real Indonesian house
// with dark navy solar panels on the roof, natural sunlight, real roof /
// wall / glass textures, a real residential environment, photographic
// depth of field and shadows. Animation, cartoon, illustration, isometric
// 3D render, clip-art, flat vector, and deterministic code-drawn
// composites (SVG/HTML/canvas/PIL) are all banned as the final product;
// the navy-yellow portrait poster layout with its hook text and labels
// stays as a text overlay above/around the photo. The QC checklist
// carries an explicit photorealism point that gates "siap" and auto-retry
// exactly like the technical points.

type OwnerRevisionNote = {
  employeeName: string;
  category: string;
  text: string;
};

/**
 * Newest owner revision notes from the visual/design employees (desainer +
 * editor presets and whoever owns the Visual step), relevant to this task:
 * tied to the task, or sharing at least two significant words with the
 * title/brief (the solar-panel notes live in Bima/Alya memory with no
 * taskId). Newest first, so a newer note overrides an older one.
 */
async function loadOwnerRevisionNotes(
  db: Db,
  task: { id: number; title: string; brief: string },
  steps: { name: string; employeeId: number | null }[],
): Promise<OwnerRevisionNote[]> {
  const empRows = await db.select().from(schema.employees);
  const visualIds = new Set<number>();
  for (const e of empRows) {
    if (e.presetKey === "desainer" || e.presetKey === "editor") {
      visualIds.add(e.id);
    }
  }
  for (const s of steps) {
    if (s.employeeId && /visual|storyboard|desain/i.test(s.name)) {
      visualIds.add(s.employeeId);
    }
  }
  if (visualIds.size === 0) return [];
  const rows = await db
    .select()
    .from(schema.employeeMemories)
    .where(
      sql`${schema.employeeMemories.employeeId} IN (${sql.join(
        [...visualIds].map((id) => sql`${id}`),
        sql`, `,
      )}) AND ${schema.employeeMemories.category} IN ('catatan_owner', 'kesalahan_dihindari')`,
    )
    .orderBy(desc(schema.employeeMemories.id))
    .limit(60);
  const stop = new Set([
    "bikin",
    "konten",
    "untuk",
    "dengan",
    "yang",
    "dari",
    "pada",
    "jasa",
    "buat",
    "atau",
    "ini",
    "itu",
  ]);
  const tokens = new Set(
    `${task.title} ${task.brief}`
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 4 && !stop.has(w)),
  );
  const nameById = new Map(empRows.map((e) => [e.id, e.name]));
  const seen = new Set<string>();
  const notes: OwnerRevisionNote[] = [];
  for (const row of rows) {
    if (row.taskId !== null && row.taskId !== task.id) continue;
    if (row.taskId === null) {
      const words = new Set(
        row.text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean),
      );
      let overlap = 0;
      for (const t of tokens) if (words.has(t)) overlap += 1;
      if (overlap < 2) continue;
    }
    const key = row.text.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    notes.push({
      employeeName: nameById.get(row.employeeId) ?? "Tim visual",
      category: row.category,
      text: row.text,
    });
    if (notes.length >= 6) break;
  }
  return notes;
}

/** Highest-priority prompt block: owner revision notes, verbatim. */
function revisionPromptBlock(
  notes: OwnerRevisionNote[],
  ownerNote: string,
): string {
  if (notes.length === 0 && !ownerNote) return "";
  const lines = [
    "=== PRIORITAS TERTINGGI: CATATAN REVISI PEMILIK (MENGALAHKAN STORYBOARD) ===",
    "Instruksi di blok ini adalah perintah pemilik dan MENANG atas storyboard, naskah visual, dan konsep lama mana pun yang bertentangan dengannya. Bila storyboard menyebut konsep yang dilarang di sini, konsep itu DIBATALKAN dan tidak boleh digambar. Catatan diurutkan dari yang TERBARU; bila dua catatan bertentangan, yang terbaru yang berlaku. Semua larangan eksplisit di blok ini wajib dipatuhi persis.",
  ];
  notes.forEach((n, i) => {
    lines.push(
      `${i + 1}. [${i === 0 ? "terbaru — " : ""}${n.employeeName}, ${MEMORY_CATEGORY_LABELS[n.category as MemoryCategory] ?? n.category}] "${n.text}"`,
    );
  });
  if (ownerNote) {
    lines.push(
      `CATATAN REVISI PEMILIK DARI KARTU TUGAS (verbatim, wajib dipenuhi persis): "${ownerNote}"`,
    );
  }
  lines.push("=== AKHIR BLOK PRIORITAS TERTINGGI ===");
  return lines.join("\n");
}

function isSolarPanelTask(
  task: { title: string; brief: string },
  notes: OwnerRevisionNote[],
  ownerNote: string,
): boolean {
  return /solar panel|panel surya/i.test(
    `${task.title} ${task.brief} ${ownerNote} ${notes.map((n) => n.text).join(" ")}`,
  );
}

// Photorealism QC point (owner verdict 2026-12-13, "Fotorealistik, kayak
// foto asli"): technical points passing is not enough — the main visual
// must read as a real camera photograph, not animation/illustration. This
// point gates "siap" and triggers the same auto-retry as every other
// point. The navy-yellow poster bands/labels are a text overlay and do
// not by themselves fail this point; the photographed scene must.
const PHOTOREAL_QC_POINT =
  "Fotorealisme: visual utama terbaca sebagai FOTO ASLI hasil kamera — rumah tinggal nyata dengan cahaya matahari alami, tekstur nyata pada genteng atap, dinding plester, dan kaca jendela, lingkungan perumahan nyata, depth of field dan bayangan fotografis yang wajar. GAGAL bila visual utama terlihat seperti animasi, kartun, ilustrasi (termasuk ilustrasi AI kaya detail), render isometrik 3D, clip-art, atau vektor datar: permukaan terlalu mulus/seragam, outline gambar, shading bergaya kartun, atau proporsi miniatur mainan. Band teks poster navy-kuning dan label pill adalah overlay teks di atas/sekitar foto dan tidak menggagalkan poin ini selama adegan fotonya sendiri fotorealistik.";

const PHOTOREAL_RULE =
  "GAYA WAJIB: FOTOREALISTIK seperti foto asli hasil kamera (foto properti/perumahan nyata, lensa 24-35mm, cahaya matahari alami siang hari, tekstur nyata genteng/dinding/kaca, lingkungan perumahan nyata, depth of field dan bayangan fotografis wajar, detail foto tajam). DILARANG KERAS gaya animasi, kartun, ilustrasi, render isometrik 3D, clip-art, vektor datar/flat vector, ikon sederhana, dan komposit vektor deterministik hasil gambar kode (SVG/HTML/canvas/PIL) sebagai produk final. Layout poster portrait navy-kuning dengan teks hook dan label dipertahankan sebagai overlay teks grafis di atas/di sekitar foto; adegan di tengahnya harus foto asli, bukan gambar ilustrasi.";

// Owner-locked QC checklist for the solar-panel image (from the approved
// revision brief + the two failed QC rounds).
const SOLAR_QC_CHECKLIST = [
  PHOTOREAL_QC_POINT,
  "Panel surya di atap menghadap penonton berwarna biru navy gelap SOLID merata (flat, sama gelapnya di semua panel), tanpa gradasi pucat dan tanpa garis putus-putus/dashed; garis grid panel tipis yang solid boleh.",
  "Tanpa bayangan pohon dan tanpa siluet daun/ranting sama sekali di atap, panel, maupun rumah.",
  "Panah bawah tepat SATU di seluruh gambar (tidak ada panah kedua atau panah ganda).",
  "Dinding/fasad rumah cukup tinggi dan kontras jelas terhadap latar; rumah tidak washed-out dan tidak didominasi atap saja.",
  'Semua teks hook dan label ejaannya persis: "JANGAN PASANG DULU!", "Atap Rumahmu Sudah Cocok Buat Solar Panel?", "Cek dulu 3 hal ini sebelum ambil keputusan.", "Kondisi Atap", "Bayangan", "Kebutuhan Listrik", "Penjelasannya di caption ↓" — tanpa salah eja dan tanpa teks tambahan.',
];

const GENERIC_QC_CHECKLIST = [
  PHOTOREAL_QC_POINT,
  "Teks hook utama tampil persis ejaannya seperti naskah yang disetujui dan terbaca jelas sebagai thumbnail.",
  "Komposisi vertikal 9:16 dengan margin aman; elemen utama utuh, tidak terpotong frame.",
  "Visual utama jelas dan kontras, tidak pucat/washed-out.",
  "Tanpa watermark, logo merek, angka/klaim yang tidak disetujui, atau teks tambahan di luar naskah.",
];

/** Visual QC checklist derived from the owner revision notes. */
async function buildImageQcChecklist(
  ctx: Ctx,
  task: { title: string; brief: string },
  notes: OwnerRevisionNote[],
  ownerNote: string,
): Promise<string[]> {
  if (isSolarPanelTask(task, notes, ownerNote)) {
    const items = [...SOLAR_QC_CHECKLIST];
    if (ownerNote) {
      items.push(
        `Catatan revisi pemilik dari kartu tugas terpenuhi persis: "${ownerNote}"`,
      );
    }
    return items;
  }
  if (notes.length === 0 && !ownerNote) return [...GENERIC_QC_CHECKLIST];
  try {
    const derived = await ctx.inference.complete(
      `Ubah catatan revisi pemilik berikut menjadi checklist QC VISUAL untuk memeriksa satu gambar final tugas "${task.title}". Setiap poin harus bisa dinilai lolos/gagal hanya dengan MELIHAT gambarnya (warna, bentuk, jumlah elemen, ejaan teks, komposisi), spesifik dan tidak ambigu, termasuk larangan eksplisitnya sebagai poin tersendiri. Jangan melemahkan atau menghilangkan larangan apa pun; bila catatan bertentangan, yang terbaru menang.\n\n${revisionPromptBlock(notes, ownerNote)}`,
      {
        system:
          "Kamu adalah pemeriksa QC visual kantor kreator konten yang mengubah catatan revisi pemilik menjadi checklist pemeriksaan gambar yang tegas.",
        schema: z.object({
          items: z
            .array(z.string().min(8).max(400))
            .min(3)
            .max(8)
            .describe(
              "Poin checklist QC visual, Bahasa Indonesia, masing-masing satu kriteria yang bisa dinilai lolos/gagal dari gambar.",
            ),
        }),
        timeout_secs: 120,
      },
    );
    // The photorealism point always gates, even when the checklist is
    // derived from owner notes by inference.
    return [PHOTOREAL_QC_POINT, ...derived.items];
  } catch {
    return [
      ...GENERIC_QC_CHECKLIST,
      ...notes.map((n) => `Memenuhi catatan revisi pemilik: "${n.text}"`),
      ...(ownerNote
        ? [`Memenuhi catatan revisi pemilik dari kartu tugas: "${ownerNote}"`]
        : []),
    ];
  }
}

type ProductQc = {
  status: string;
  runId?: string;
  attempts: number;
  checkedAt: string | null;
  checklist: string[];
  items: { label: string; pass: boolean; note: string }[];
  failed: string[];
  placeholders?: string[];
};

function parseProductQc(json: string | null): ProductQc | null {
  if (!json) return null;
  try {
    const raw = JSON.parse(json) as Partial<ProductQc>;
    return {
      status: typeof raw.status === "string" ? raw.status : "proses",
      runId: typeof raw.runId === "string" ? raw.runId : undefined,
      attempts: typeof raw.attempts === "number" ? raw.attempts : 0,
      checkedAt: typeof raw.checkedAt === "string" ? raw.checkedAt : null,
      checklist: Array.isArray(raw.checklist)
        ? raw.checklist.filter((x): x is string => typeof x === "string")
        : [],
      items: Array.isArray(raw.items)
        ? raw.items
            .filter(
              (x): x is { label: string; pass: boolean; note: string } =>
                !!x &&
                typeof x === "object" &&
                typeof (x as { label?: unknown }).label === "string",
            )
            .map((x) => ({
              label: x.label,
              pass: x.pass === true,
              note: typeof x.note === "string" ? x.note : "",
            }))
        : [],
      failed: Array.isArray(raw.failed)
        ? raw.failed.filter((x): x is string => typeof x === "string")
        : [],
      placeholders: Array.isArray(raw.placeholders)
        ? raw.placeholders.filter((x): x is string => typeof x === "string")
        : [],
    };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Client reference documents (owner order 2026-12-13: "tambahin upload
// dokumen ya bray, boleh gambar ataupun PDF karena Calon Client kan ada
// Compro dan Gambar Produk/layanannya di Dalam Dokumen tersebut bisa
// digunakan"). The owner uploads JPG/PNG/WebP images and/or a company
// profile PDF per task; the document is the source of truth for business
// data (name, city, address, WhatsApp, hours, services, prices) that
// fills content, replaces placeholders, and feeds JSON-LD
// LocalBusiness/FAQPage — never invent data beyond the document/brief.
// PDF text is extracted with unpdf for employee context; images embedded
// in the PDF are extracted (max 8, first 15 pages, min 160x120) into
// image attachments the finished product can use instead of placeholder
// slots. Honest limits: a scanned PDF without a text layer yields no
// text, and images beyond the caps are not extracted — the UI says so
// and separate image upload is the fallback path.
// ---------------------------------------------------------------------------

const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
const ATTACHMENT_MAX_FILES = 12;
const ATTACHMENT_WORKING_MAX_BASE64 = 1_000_000;
const PDF_EXTRACT_MAX_PAGES = 15;
const PDF_EXTRACT_MAX_IMAGES = 8;
const ATTACHMENT_CONTENT_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
]);

type AttachmentRow = typeof schema.taskAttachments.$inferSelect;

async function loadTaskAttachments(
  db: Db,
  taskId: number,
): Promise<AttachmentRow[]> {
  return db
    .select()
    .from(schema.taskAttachments)
    .where(eq(schema.taskAttachments.taskId, taskId))
    .orderBy(asc(schema.taskAttachments.id));
}

function attachmentKindLabel(kind: string): string {
  return kind === "pdf"
    ? "PDF dokumen client"
    : kind === "gambar_pdf"
      ? "gambar hasil ekstrak PDF client"
      : "gambar client";
}

/**
 * Prompt block carrying the client documents into an employee step or
 * production run: file inventory + extracted PDF text (budget-capped).
 */
function attachmentContextBlock(
  rows: AttachmentRow[],
  maxTextChars = 6000,
): string {
  if (rows.length === 0) return "";
  const lines = rows.map(
    (r) =>
      `- [Lampiran #${r.id}] "${r.fileName}" (${attachmentKindLabel(r.kind)}, ${Math.max(1, Math.round(r.sizeBytes / 1024))} KB${r.pageCount ? `, ${r.pageCount} halaman` : ""}${r.extractedText ? `, teks terekstrak ${r.extractedText.length} karakter` : ""})`,
  );
  let budget = maxTextChars;
  const texts: string[] = [];
  for (const r of rows) {
    if (!r.extractedText || budget <= 0) continue;
    const slice = r.extractedText.slice(0, budget);
    budget -= slice.length;
    texts.push(
      `--- Teks terekstrak dari "${r.fileName}"${slice.length < r.extractedText.length ? " (dipotong)" : ""} ---\n${slice}`,
    );
  }
  return `\n\nDOKUMEN REFERENSI CLIENT yang diunggah pemilik untuk tugas ini (sumber kebenaran data bisnis — nama bisnis, kota/area layanan, alamat, WhatsApp, jam operasional, layanan, harga — untuk mengisi konten, mengganti placeholder, dan mengisi JSON-LD LocalBusiness/FAQPage; tandai sumbernya, jangan mengarang data di luar dokumen ini dan brief; gambar lampiran adalah aset visual produk/layanan/logo client yang bisa dipakai di produk akhir menggantikan placeholder):\n${lines.join("\n")}${texts.length > 0 ? `\n${texts.join("\n\n")}` : ""}`;
}

/** Image attachments as inference vision inputs (jpeg/png working copies). */
function attachmentVisionImages(rows: AttachmentRow[]) {
  return rows
    .filter(
      (r) =>
        r.workingDataBase64 &&
        (r.workingContentType === "image/jpeg" ||
          r.workingContentType === "image/png"),
    )
    .slice(0, 3)
    .map((r) => ({
      dataBase64: r.workingDataBase64 as string,
      mimeType: r.workingContentType as "image/jpeg" | "image/png",
      filename: r.fileName,
      caption: `Dokumen/gambar client: ${r.fileName} (${attachmentKindLabel(r.kind)})`,
    }));
}

// Baseline JPEG encoder (4:4:4, standard Annex K tables, pure JS —
// action code must not import Node/Bun host modules) for images extracted
// from PDFs: unpdf returns raw RGBA pixels. Verified against a reference
// decoder (colors round-trip within +-2 per channel).
const JPEG_LUM_Q = [16,11,10,16,24,40,51,61,12,12,14,19,26,58,60,55,14,13,16,24,40,57,69,56,14,17,22,29,51,87,80,62,18,22,37,56,68,109,103,77,24,35,55,64,81,104,113,92,49,64,78,87,103,121,120,101,72,92,95,98,112,100,103,99];
const JPEG_CHR_Q = [17,18,24,47,99,99,99,99,18,21,26,66,99,99,99,99,24,26,56,99,99,99,99,99,47,66,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99];
const JPEG_ZIGZAG = [0,1,8,16,9,2,3,10,17,24,32,25,18,11,4,5,12,19,26,33,40,48,41,34,27,20,13,6,7,14,21,28,35,42,49,56,57,50,43,36,29,22,15,23,30,37,44,51,58,59,52,45,38,31,39,46,53,60,61,54,47,55,62,63];
const JPEG_DC_LUM_BITS = [0,1,5,1,1,1,1,1,1,0,0,0,0,0,0,0];
const JPEG_DC_VALS = [0,1,2,3,4,5,6,7,8,9,10,11];
const JPEG_DC_CHR_BITS = [0,3,1,1,1,1,1,1,1,1,1,0,0,0,0,0];
const JPEG_AC_LUM_BITS = [0,2,1,3,3,2,4,3,5,5,4,4,0,0,1,0x7d];
const JPEG_AC_LUM_VALS = [0x01,0x02,0x03,0x00,0x04,0x11,0x05,0x12,0x21,0x31,0x41,0x06,0x13,0x51,0x61,0x07,0x22,0x71,0x14,0x32,0x81,0x91,0xa1,0x08,0x23,0x42,0xb1,0xc1,0x15,0x52,0xd1,0xf0,0x24,0x33,0x62,0x72,0x82,0x09,0x0a,0x16,0x17,0x18,0x19,0x1a,0x25,0x26,0x27,0x28,0x29,0x2a,0x34,0x35,0x36,0x37,0x38,0x39,0x3a,0x43,0x44,0x45,0x46,0x47,0x48,0x49,0x4a,0x53,0x54,0x55,0x56,0x57,0x58,0x59,0x5a,0x63,0x64,0x65,0x66,0x67,0x68,0x69,0x6a,0x73,0x74,0x75,0x76,0x77,0x78,0x79,0x7a,0x83,0x84,0x85,0x86,0x87,0x88,0x89,0x8a,0x92,0x93,0x94,0x95,0x96,0x97,0x98,0x99,0x9a,0xa2,0xa3,0xa4,0xa5,0xa6,0xa7,0xa8,0xa9,0xaa,0xb2,0xb3,0xb4,0xb5,0xb6,0xb7,0xb8,0xb9,0xba,0xc2,0xc3,0xc4,0xc5,0xc6,0xc7,0xc8,0xc9,0xca,0xd2,0xd3,0xd4,0xd5,0xd6,0xd7,0xd8,0xd9,0xda,0xe1,0xe2,0xe3,0xe4,0xe5,0xe6,0xe7,0xe8,0xe9,0xea,0xf1,0xf2,0xf3,0xf4,0xf5,0xf6,0xf7,0xf8,0xf9,0xfa];
const JPEG_AC_CHR_BITS = [0,2,1,2,4,4,3,4,7,5,4,4,0,1,2,0x77];
const JPEG_AC_CHR_VALS = [0x00,0x01,0x02,0x03,0x11,0x04,0x05,0x21,0x31,0x06,0x12,0x41,0x51,0x07,0x61,0x71,0x13,0x22,0x32,0x81,0x08,0x14,0x42,0x91,0xa1,0xb1,0xc1,0x09,0x23,0x33,0x52,0xf0,0x15,0x62,0x72,0xd1,0x0a,0x16,0x24,0x34,0xe1,0x25,0xf1,0x17,0x18,0x19,0x1a,0x26,0x27,0x28,0x29,0x2a,0x35,0x36,0x37,0x38,0x39,0x3a,0x43,0x44,0x45,0x46,0x47,0x48,0x49,0x4a,0x53,0x54,0x55,0x56,0x57,0x58,0x59,0x5a,0x63,0x64,0x65,0x66,0x67,0x68,0x69,0x6a,0x73,0x74,0x75,0x76,0x77,0x78,0x79,0x7a,0x82,0x83,0x84,0x85,0x86,0x87,0x88,0x89,0x8a,0x92,0x93,0x94,0x95,0x96,0x97,0x98,0x99,0x9a,0xa2,0xa3,0xa4,0xa5,0xa6,0xa7,0xa8,0xa9,0xaa,0xb2,0xb3,0xb4,0xb5,0xb6,0xb7,0xb8,0xb9,0xba,0xc2,0xc3,0xc4,0xc5,0xc6,0xc7,0xc8,0xc9,0xca,0xd2,0xd3,0xd4,0xd5,0xd6,0xd7,0xd8,0xd9,0xda,0xe2,0xe3,0xe4,0xe5,0xe6,0xe7,0xe8,0xe9,0xea,0xf2,0xf3,0xf4,0xf5,0xf6,0xf7,0xf8,0xf9,0xfa];

function jpegHuffCodes(
  bits: number[],
  vals: number[],
): Map<number, { code: number; len: number }> {
  const codes = new Map<number, { code: number; len: number }>();
  let code = 0;
  let k = 0;
  for (let len = 1; len <= 16; len++) {
    for (let i = 0; i < (bits[len - 1] ?? 0); i++) {
      codes.set(vals[k++] ?? 0, { code, len });
      code++;
    }
    code <<= 1;
  }
  return codes;
}

function jpegScaleQ(base: number[], quality: number): number[] {
  const q = Math.min(100, Math.max(1, quality));
  const scale = q < 50 ? 5000 / q : 200 - q * 2;
  return base.map((v) =>
    Math.min(255, Math.max(1, Math.floor((v * scale + 50) / 100))),
  );
}

const JPEG_COS: number[][] = Array.from({ length: 8 }, (_, u) =>
  Array.from({ length: 8 }, (_, x) =>
    Math.cos(((2 * x + 1) * u * Math.PI) / 16),
  ),
);

function jpegFdctQuant(block: Float64Array, qtable: number[]): Int32Array {
  const tmp = new Float64Array(64);
  const out = new Int32Array(64);
  for (let y = 0; y < 8; y++) {
    for (let u = 0; u < 8; u++) {
      let s = 0;
      for (let x = 0; x < 8; x++) {
        s += (block[y * 8 + x] ?? 0) * (JPEG_COS[u]?.[x] ?? 0);
      }
      tmp[y * 8 + u] = s * 0.5;
    }
  }
  for (let x = 0; x < 8; x++) {
    for (let v = 0; v < 8; v++) {
      let s = 0;
      for (let y = 0; y < 8; y++) {
        s += (tmp[y * 8 + x] ?? 0) * (JPEG_COS[v]?.[y] ?? 0);
      }
      const cu = x === 0 ? Math.SQRT1_2 : 1;
      const cv = v === 0 ? Math.SQRT1_2 : 1;
      out[v * 8 + x] = Math.round(
        (s * 0.5 * cu * cv) / (qtable[v * 8 + x] ?? 1),
      );
    }
  }
  return out;
}

function encodeJpegRgba(
  rgba: Uint8Array,
  width: number,
  height: number,
  quality = 85,
): Uint8Array {
  const lumQ = jpegScaleQ(JPEG_LUM_Q, quality);
  const chrQ = jpegScaleQ(JPEG_CHR_Q, quality);
  const dcLum = jpegHuffCodes(JPEG_DC_LUM_BITS, JPEG_DC_VALS);
  const acLum = jpegHuffCodes(JPEG_AC_LUM_BITS, JPEG_AC_LUM_VALS);
  const dcChr = jpegHuffCodes(JPEG_DC_CHR_BITS, JPEG_DC_VALS);
  const acChr = jpegHuffCodes(JPEG_AC_CHR_BITS, JPEG_AC_CHR_VALS);
  const bytes: number[] = [];
  const marker = (m: number, payload?: number[]) => {
    bytes.push(0xff, m);
    if (payload) {
      bytes.push(((payload.length + 2) >> 8) & 0xff, (payload.length + 2) & 0xff);
      bytes.push(...payload);
    }
  };
  marker(0xd8);
  const dqt: number[] = [];
  for (const [id, table] of [
    [0, lumQ],
    [1, chrQ],
  ] as const) {
    dqt.push(id);
    for (let i = 0; i < 64; i++) dqt.push(table[JPEG_ZIGZAG[i] ?? 0] ?? 1);
  }
  marker(0xdb, dqt);
  marker(0xc0, [
    8,
    (height >> 8) & 0xff, height & 0xff,
    (width >> 8) & 0xff, width & 0xff,
    3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1,
  ]);
  const dht: number[] = [];
  for (const [id, bits, vals] of [
    [0x00, JPEG_DC_LUM_BITS, JPEG_DC_VALS],
    [0x10, JPEG_AC_LUM_BITS, JPEG_AC_LUM_VALS],
    [0x01, JPEG_DC_CHR_BITS, JPEG_DC_VALS],
    [0x11, JPEG_AC_CHR_BITS, JPEG_AC_CHR_VALS],
  ] as const) {
    dht.push(id, ...bits, ...vals);
  }
  marker(0xc4, dht);
  marker(0xda, [3, 1, 0x00, 2, 0x11, 3, 0x11, 0, 63, 0]);

  let bitBuf = 0;
  let bitLen = 0;
  const emit = (code: number, len: number) => {
    bitBuf = (bitBuf << len) | code;
    bitLen += len;
    while (bitLen >= 8) {
      const byte = (bitBuf >> (bitLen - 8)) & 0xff;
      bytes.push(byte);
      if (byte === 0xff) bytes.push(0);
      bitLen -= 8;
      bitBuf &= (1 << bitLen) - 1;
    }
  };
  const category = (v: number) => {
    let n = Math.abs(v);
    let c = 0;
    while (n) {
      c++;
      n >>= 1;
    }
    return c;
  };
  const encodeBlock = (
    coef: Int32Array,
    dcTable: Map<number, { code: number; len: number }>,
    acTable: Map<number, { code: number; len: number }>,
    prevDc: number,
  ): number => {
    const zz = JPEG_ZIGZAG.map((i) => coef[i] ?? 0);
    const diff = (zz[0] ?? 0) - prevDc;
    const cat = category(diff);
    const dc = dcTable.get(cat);
    if (dc) emit(dc.code, dc.len);
    if (cat > 0) emit((diff >= 0 ? diff : diff - 1) & ((1 << cat) - 1), cat);
    let run = 0;
    for (let i = 1; i < 64; i++) {
      const value = zz[i] ?? 0;
      if (value === 0) {
        run++;
        continue;
      }
      while (run > 15) {
        const zrl = acTable.get(0xf0);
        if (zrl) emit(zrl.code, zrl.len);
        run -= 16;
      }
      const catA = category(value);
      const ac = acTable.get((run << 4) | catA);
      if (ac) emit(ac.code, ac.len);
      emit((value >= 0 ? value : value - 1) & ((1 << catA) - 1), catA);
      run = 0;
    }
    if (run > 0) {
      const eob = acTable.get(0x00);
      if (eob) emit(eob.code, eob.len);
    }
    return zz[0] ?? 0;
  };
  const sample = (x: number, y: number, channel: number): number => {
    const cx = Math.min(width - 1, x);
    const cy = Math.min(height - 1, y);
    const i = (cy * width + cx) * 4;
    const a = (rgba[i + 3] ?? 255) / 255;
    const r = (rgba[i] ?? 0) * a + 255 * (1 - a);
    const g = (rgba[i + 1] ?? 0) * a + 255 * (1 - a);
    const b = (rgba[i + 2] ?? 0) * a + 255 * (1 - a);
    if (channel === 0) return 0.299 * r + 0.587 * g + 0.114 * b - 128;
    if (channel === 1) return -0.168736 * r - 0.331264 * g + 0.5 * b;
    return 0.5 * r - 0.418688 * g - 0.081312 * b;
  };
  let prevY = 0;
  let prevCb = 0;
  let prevCr = 0;
  for (let by = 0; by < height; by += 8) {
    for (let bx = 0; bx < width; bx += 8) {
      for (let channel = 0; channel < 3; channel++) {
        const block = new Float64Array(64);
        for (let y = 0; y < 8; y++) {
          for (let x = 0; x < 8; x++) {
            block[y * 8 + x] = sample(bx + x, by + y, channel);
          }
        }
        const coef = jpegFdctQuant(block, channel === 0 ? lumQ : chrQ);
        if (channel === 0) prevY = encodeBlock(coef, dcLum, acLum, prevY);
        else if (channel === 1) prevCb = encodeBlock(coef, dcChr, acChr, prevCb);
        else prevCr = encodeBlock(coef, dcChr, acChr, prevCr);
      }
    }
  }
  if (bitLen > 0) {
    const byte =
      ((bitBuf << (8 - bitLen)) | ((1 << (8 - bitLen)) - 1)) & 0xff;
    bytes.push(byte);
    if (byte === 0xff) bytes.push(0);
  }
  marker(0xd9);
  return new Uint8Array(bytes);
}

/** Box-average downscale of raw RGBA to at most maxWidth wide. */
function downscaleRgba(
  rgba: Uint8Array,
  width: number,
  height: number,
  maxWidth: number,
): { data: Uint8Array; width: number; height: number } {
  if (width <= maxWidth) return { data: rgba, width, height };
  const scale = maxWidth / width;
  const outW = maxWidth;
  const outH = Math.max(1, Math.round(height * scale));
  const out = new Uint8Array(outW * outH * 4);
  for (let y = 0; y < outH; y++) {
    const y0 = Math.floor(y / scale);
    const y1 = Math.min(height, Math.max(y0 + 1, Math.floor((y + 1) / scale)));
    for (let x = 0; x < outW; x++) {
      const x0 = Math.floor(x / scale);
      const x1 = Math.min(width, Math.max(x0 + 1, Math.floor((x + 1) / scale)));
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let yy = y0; yy < y1; yy++) {
        for (let xx = x0; xx < x1; xx++) {
          const i = (yy * width + xx) * 4;
          r += rgba[i] ?? 0;
          g += rgba[i + 1] ?? 0;
          b += rgba[i + 2] ?? 0;
          a += rgba[i + 3] ?? 0;
          n++;
        }
      }
      const o = (y * outW + x) * 4;
      out[o] = Math.round(r / n);
      out[o + 1] = Math.round(g / n);
      out[o + 2] = Math.round(b / n);
      out[o + 3] = Math.round(a / n);
    }
  }
  return { data: out, width: outW, height: outH };
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Extracts text + embedded images from an uploaded client PDF. Extracted
 * images become their own image attachments (kind gambar_pdf) with a PNG
 * blob for preview/download and a capped working copy employees and the
 * production agent can read. Failures are reported honestly in `note` —
 * the PDF itself stays stored either way.
 */
async function extractPdfAttachment(
  ctx: Ctx,
  db: Db,
  taskId: number,
  pdfRow: AttachmentRow,
  bytes: Uint8Array,
): Promise<{
  extractedText: string | null;
  pageCount: number | null;
  imagesCreated: number;
  note: string;
}> {
  try {
    const pdf = await getDocumentProxy(bytes);
    const pageCount = pdf.numPages;
    const { text } = await extractText(pdf, { mergePages: true });
    const extractedText = text.trim().slice(0, 60_000) || null;
    let imagesCreated = 0;
    const pagesToScan = Math.min(pageCount, PDF_EXTRACT_MAX_PAGES);
    for (
      let page = 1;
      page <= pagesToScan && imagesCreated < PDF_EXTRACT_MAX_IMAGES;
      page++
    ) {
      let images: Awaited<ReturnType<typeof extractImages>> = [];
      try {
        images = await extractImages(pdf, page);
      } catch {
        continue; // one bad page must not lose the rest of the document
      }
      for (const image of images) {
        if (imagesCreated >= PDF_EXTRACT_MAX_IMAGES) break;
        if (image.width < 160 || image.height < 120) continue;
        const scaled = downscaleRgba(image.data, image.width, image.height, 1200);
        const jpg = encodeJpegRgba(scaled.data, scaled.width, scaled.height, 85);
        const fileName = `${pdfRow.fileName.replace(/\.pdf$/i, "")} — gambar hal. ${page}${imagesCreated > 0 ? ` (${imagesCreated + 1})` : ""}.jpg`;
        const blobKey = `lampiran/tugas-${taskId}-${Date.now()}-pdf-hal${page}-${imagesCreated + 1}.jpg`;
        await ctx.blobs.put(blobKey, jpg, { contentType: "image/jpeg" });
        const working = bytesToBase64(jpg);
        await db.insert(schema.taskAttachments).values({
          taskId,
          fileName,
          contentType: "image/jpeg",
          sizeBytes: jpg.length,
          blobKey,
          kind: "gambar_pdf",
          sourceAttachmentId: pdfRow.id,
          workingDataBase64:
            working.length <= ATTACHMENT_WORKING_MAX_BASE64 ? working : null,
          workingContentType: "image/jpeg",
        });
        imagesCreated++;
      }
    }
    const notes: string[] = [];
    if (!extractedText) {
      notes.push(
        "teks PDF tidak terbaca (kemungkinan hasil scan tanpa lapisan teks) — data bisnisnya belum bisa dipakai karyawan; unggah gambar produk/layanannya terpisah bila perlu",
      );
    }
    if (pageCount > PDF_EXTRACT_MAX_PAGES) {
      notes.push(
        `gambar hanya diekstrak dari ${PDF_EXTRACT_MAX_PAGES} halaman pertama dari ${pageCount} halaman`,
      );
    }
    return {
      extractedText,
      pageCount,
      imagesCreated,
      note: notes.join("; "),
    };
  } catch (e) {
    return {
      extractedText: null,
      pageCount: null,
      imagesCreated: 0,
      note: `PDF tersimpan tapi isinya gagal diekstrak (${e instanceof Error ? e.message : "error tidak diketahui"}) — karyawan belum bisa membaca isinya; unggah gambar produk/layanannya terpisah bila perlu`,
    };
  }
}

async function produceProduct(
  ctx: Ctx,
  db: Db,
  taskId: number,
  opts?: { revisionNote?: string },
): Promise<{ status: "siap" | "proses" | "gagal"; error?: string }> {
  const taskRows = await db
    .select()
    .from(schema.tasks)
    .where(eq(schema.tasks.id, taskId))
    .limit(1);
  const task = taskRows[0];
  if (!task) return { status: "gagal", error: "Tugas tidak ditemukan." };
  const steps = await db
    .select()
    .from(schema.taskSteps)
    .where(eq(schema.taskSteps.taskId, task.id))
    .orderBy(asc(schema.taskSteps.stepIndex));
  const oldBlobKey = task.productBlobKey;
  // Owner revision note: an explicitly passed note (task-card field) wins
  // and is stored on the task; otherwise the stored note is reused.
  const ownerNote = (
    opts?.revisionNote !== undefined
      ? opts.revisionNote
      : (task.productRevisionNote ?? "")
  ).trim();
  const revisionNotes =
    task.format === "gambar"
      ? await loadOwnerRevisionNotes(db, task, steps)
      : [];
  const revisionBlock = revisionPromptBlock(revisionNotes, ownerNote);
  const attachments = await loadTaskAttachments(db, task.id);
  const attachmentBlock = attachmentContextBlock(attachments, 4000);

  await db
    .update(schema.tasks)
    .set({
      productStatus: "proses",
      productKind: task.format,
      productError: null,
      productRevisionNote: ownerNote || null,
      // A fresh image run clears the previous QC verdict; the new run's
      // checklist is stored when production starts below.
      ...(task.format === "gambar" || task.format === "landing" || isMotionTask(task)
        ? { productQcJson: null }
        : {}),
      updatedAt: new Date(),
    })
    .where(eq(schema.tasks.id, task.id));

  try {
    const settings = await loadSettingsMap(db);
    const outputCap = task.format === "landing" ? 3500 : 8000;
    const approvedOutputs = steps
      .filter((s) => s.output)
      .map((s) => `[${s.name}]\n${(s.output ?? "").slice(0, outputCap)}`)
      .join("\n\n");
    const formatLabel =
      task.format === "video"
        ? `video pendek vertikal 9:16, model ${task.videoModel}`
        : task.format === "gambar"
          ? "gambar vertikal 9:16 dengan caption"
          : task.format === "landing"
            ? "landing page website UMKM — satu file HTML mandiri siap pakai"
            : "teks siap posting";
    const landingMetaGuide =
      task.format === "landing"
        ? `\nKhusus landing page: judul adalah TITLE TAG unik berisi keyword utama + lokasi (maksimal sekitar 60 karakter); keywords adalah kata kunci pencarian lokal (layanan + kota dan variasinya); deskripsi adalah META DESCRIPTION 150-160 karakter berisi keyword + lokasi + ajakan bertindak, tanpa hashtag; promptVisual adalah ringkasan arah desain final (karakter visual, palet, tipografi, tata letak section) mengikuti materi yang disetujui, termasuk rencana JSON-LD LocalBusiness/subtype + FAQPage, og:image/twitter:image, dan aset gambar client dari dokumen lampiran yang akan dipakai. Data bisnis dari dokumen client lampiran adalah sumber kebenaran untuk nama/kota/harga/kontak — pakai itu, jangan mengarang.\n${LANDING_STANDARDS}`
        : isMotionTask(task)
          ? `\nKhusus video /motion (skill ${MOTION_SKILL_VERSION}): judul adalah judul posting pendek hook-driven membawa keyword topik; keywords adalah keyword topik/brand/discovery; deskripsi adalah 1-3 kalimat dalam bahasa video yang berakhir CTA engagement yang SAMA dengan di dalam video (kata kunci + pilihan nomor bila kode 2A) lalu 5-10 hashtag campuran topik/brand/discovery (#Shorts #FYP); promptVisual adalah ringkasan spec produksi final mengikuti Gate 3/Gate 4 yang disetujui (spec kode terkunci, realistic assets, ilustrasi besar di bawah kotak checklist, animation principles, motion offset, presenter Jangkar, subtitle stiker) — jangan mengubah spec/naskah yang sudah disetujui.\n${MOTION_STANDARDS}`
          : "";

    type ProductMeta = {
      judul: string;
      keywords: string[];
      deskripsi: string;
      promptVisual: string;
    };
    let meta: ProductMeta;
    if (task.productTitle && task.productKeywords && task.productDescription) {
      // Re-production (any format): judul/keyword/deskripsi are already
      // final and owner-approved — preserve them exactly, never regenerate
      // the text bundle when only the product file is being remade.
      meta = {
        judul: task.productTitle,
        keywords: task.productKeywords.split(",").map((k) => k.trim()),
        deskripsi: task.productDescription,
        promptVisual: isMotionTask(task)
          ? "(ikuti spec kode + Gate 3 storyboard + Gate 4 production spec /motion yang sudah disetujui persis; judul/keyword/deskripsi tidak diubah)"
          : "(ikuti arah visual pada materi Visual & Storyboard yang sudah disetujui, subordinat terhadap catatan revisi pemilik)",
      };
    } else {
      meta = await ctx.inference.complete(
        `Kamu menyiapkan bundel PRODUK JADI final untuk diposting pemilik. Paket final di bawah ini sudah disetujui pemilik di review akhir (langkah antara selesai otomatis antar karyawan); tugasmu mengubahnya menjadi produk akhir sepaket, bukan dokumen rencana lagi.\n\nBrief: "${task.brief}"\nFormat terkunci: ${formatLabel}\nTujuan: ${task.goal}\nCTA terkunci: ${task.cta || "(ikuti pesan utama brief)"}\nBrand: ${settings.brand ?? ""} • Kanal utama: ${settings.channel ?? ""} • Audiens: ${settings.audience ?? ""} • Gaya: ${settings.style ?? ""}\n${revisionBlock ? `\n${revisionBlock}\n` : ""}${attachmentBlock}\nHasil langkah yang sudah disetujui pemilik (storyboard/visual di dalamnya SUBORDINAT terhadap blok catatan revisi pemilik di atas bila ada):\n${approvedOutputs}\n\nAturan keras: hanya pakai materi yang sudah disetujui di atas. Jangan mengarang angka, harga, promo, testimoni, merek/logo, area layanan, atau klaim hasil yang tidak ada di materi. Judul, keyword, dan deskripsi harus FINAL siap salin-tempel untuk posting (bukan penjelasan meta, bukan daftar pilihan). Deskripsi wajib memuat CTA terkunci persis dan hashtag relevan di akhir (kecuali landing page, ikuti panduan khususnya). Untuk promptVisual: tulis prompt produksi visual final yang sangat detail mengikuti storyboard/naskah yang disetujui DAN wajib mematuhi blok catatan revisi pemilik di atas sebagai prioritas tertinggi (konsep storyboard yang bertentangan dengan catatan itu dibatalkan, larangan eksplisitnya ditulis ulang di promptVisual) — komposisi vertikal 9:16, margin aman, gaya visual, warna, dan teks yang tampil di gambar/video harus dikutip PERSIS sama ejaannya dengan hook/teks layar yang disetujui; tanpa watermark, tanpa logo merek, tanpa angka/klaim yang tidak disetujui. Khusus format gambar, promptVisual wajib mengarah ke FOTOREALISTIK seperti foto asli hasil kamera (cahaya matahari alami, tekstur nyata genteng/dinding/kaca, lingkungan perumahan nyata, depth of field dan bayangan fotografis) dengan layout poster portrait navy-kuning sebagai overlay teks di atas/di sekitar foto, dan secara eksplisit melarang gaya animasi/kartun/ilustrasi/render isometrik 3D/clip-art/vektor datar. Untuk format teks, promptVisual boleh dikosongkan.${landingMetaGuide}`,
      {
        system:
          "Kamu adalah tim produksi kantor virtual kreator konten yang mengubah paket final yang sudah disetujui pemilik di review akhir menjadi produk jadi final sepaket judul, keyword, dan deskripsi siap posting.",
        schema: z.object({
          judul: z
            .string()
            .describe(
              "Judul posting final siap pakai, Bahasa Indonesia, maksimal sekitar 100 karakter, menarik tapi tanpa klaim palsu.",
            ),
          keywords: z
            .array(z.string())
            .min(5)
            .max(15)
            .describe(
              "Kata kunci pencarian relevan untuk posting ini, tanpa tanda pagar, Bahasa Indonesia/Inggris seperlunya.",
            ),
          deskripsi: z
            .string()
            .describe(
              "Deskripsi/caption final siap salin-tempel untuk posting, lengkap dengan CTA terkunci dan hashtag relevan di akhir.",
            ),
          promptVisual: z
            .string()
            .describe(
              "Prompt produksi visual final yang detail (komposisi 9:16, gaya, warna, tata letak, dan teks tampil yang dikutip persis dari hook yang disetujui). Kosongkan untuk format teks.",
            ),
        }),
          timeout_secs: 180,
          images: attachmentVisionImages(attachments),
        },
      );
    }

    const bundle = {
      productTitle: meta.judul.trim(),
      productKeywords: meta.keywords
        .map((k) => k.replace(/^#+/, "").trim())
        .filter(Boolean)
        .join(", "),
      productDescription: meta.deskripsi.trim(),
    };

    if (task.format === "gambar") {
      // Image production + visual QC gate: a production agent generates
      // the image from a prompt whose FIRST block is the owner's revision
      // notes (highest priority, overriding the storyboard), then must
      // LOOK at the result and score it against the QC checklist derived
      // from those notes, regenerating at most twice on failure. The
      // server grants "siap" only when every point passes (see
      // saveProductImage); otherwise the product is "perlu_revisi" with
      // the failed points. Judul/keyword/deskripsi in `bundle` are
      // preserved exactly on re-production (see meta reuse above).
      const checklist = await buildImageQcChecklist(
        ctx,
        task,
        revisionNotes,
        ownerNote,
      );
      const solar = isSolarPanelTask(task, revisionNotes, ownerNote);
      const composition = solar
        ? [
            `Poster vertikal 9:16: FOTO ASLI fotorealistik di bagian tengah dengan overlay teks poster navy-kuning di atas dan bawahnya, hierarki navy-kuning, kontras tinggi. ${PHOTOREAL_RULE}`,
            'Bagian atas overlay band navy gelap solid dengan aksen garis kuning tipis di tepinya: teks kuning sangat tebal "JANGAN PASANG DULU!" lalu di bawahnya teks putih tebal "Atap Rumahmu Sudah Cocok Buat Solar Panel?". Teks tajam, terbaca sebagai thumbnail, ejaan persis.',
            "Bagian tengah FOTO ASLI fotorealistik hasil kamera, seperti foto properti nyata di Indonesia pada siang cerah: satu rumah tinggal Indonesia nyata utuh tidak terpotong frame, difoto dari jalan depan rumah dengan sudut pandang fotografis tiga-perempat setinggi mata sedikit dari bawah (BUKAN isometrik, BUKAN miniatur), dinding/fasad tinggi jelas (tinggi dinding minimal setinggi atapnya) bertekstur plester cat nyata dengan detail kusen, jendela kaca asli memantulkan langit dan lingkungan, pintu kayu asli, teras dan carport nyata, pagar dan halaman/taman depan nyata, jalan perumahan dan rumah tetangga nyata yang melembut di latar dengan depth of field fotografis, langit biru nyata dengan awan alami, cahaya matahari alami dan bayangan fotografis yang wajar di tanah dan fasad (tanpa bayangan pohon di rumah). Atap miring menghadap kamera bertekstur genteng nyata yang terlihat di sekeliling panel, dipasangi deretan panel surya persegi panjang berbingkai aluminium terpasang rapi mengikuti kemiringan atap berwarna BIRU NAVY GELAP SOLID MERATA (semua panel sama gelapnya, bidang panel tetap navy gelap merata tanpa gradasi pucat; pantulan kaca fotografis sangat tipis dan wajar boleh asal warna dasar panel tetap navy gelap; garis grid sel panel tipis solid yang lebih terang); panelnya besar dan langsung terbaca sebagai solar panel walau gambar diperkecil jadi thumbnail. Keseluruhan adegan harus tidak bisa dibedakan dari foto kamera asli — BUKAN animasi, BUKAN kartun, BUKAN ilustrasi, BUKAN render 3D.",
            'Bagian bawah overlay band navy gelap solid: teks putih "Cek dulu 3 hal ini sebelum ambil keputusan.", lalu tiga pill kuning berjajar sejajar dengan ikon kecil sederhana (atap, matahari/bayangan, petir/listrik — tanpa panah pada ikon) berlabel persis "Kondisi Atap", "Bayangan", "Kebutuhan Listrik", lalu teks "Penjelasannya di caption ↓" dengan tepat satu panah bawah.',
            "LARANGAN KERAS: tanpa gaya animasi/kartun/ilustrasi/render isometrik 3D/clip-art/vektor datar, tanpa permukaan mulus seragam khas ilustrasi AI, tanpa gradasi pucat pada panel, tanpa garis putus-putus/dashed di mana pun, tanpa overlay panel transparan, tanpa pohon menaungi rumah, tanpa bayangan pohon, tanpa siluet daun/ranting di atap/panel/rumah, tanpa noda hijau di atap, tanpa panah kedua, tanpa teks tambahan, tanpa watermark, tanpa logo merek. Ejaan semua teks persis seperti tertulis di atas.",
          ].join("\n")
        : `${PHOTOREAL_RULE}\n${meta.promptVisual}\nKomposisi vertikal 9:16, margin aman, visual utama utuh tidak terpotong frame, kontras jelas tidak washed-out, cahaya alami/tekstur nyata/lingkungan nyata/depth of field fotografis, tanpa watermark/logo merek, teks yang tampil ejaannya persis dari naskah yang disetujui dan tanpa teks tambahan.`;
      const imagePrompt = revisionBlock
        ? `${revisionBlock}\n\n${composition}`
        : composition;
      const visualStep = steps.find((s) =>
        /visual|storyboard|desain/i.test(s.name),
      );
      const runId = `${Date.now()}-${hashText(imagePrompt)}`;
      await db
        .update(schema.tasks)
        .set({
          ...bundle,
          productStatus: "proses",
          productKind: "gambar",
          productQcJson: JSON.stringify({
            status: "proses",
            runId,
            attempts: 0,
            checkedAt: null,
            checklist,
            items: [],
            failed: [],
          } satisfies ProductQc),
          updatedAt: new Date(),
        })
        .where(eq(schema.tasks.id, task.id));
      const spawn = await ctx.agent.spawnTask(
        `Produksi GAMBAR FINAL + GERBANG QC VISUAL untuk Virtual Office 3D, tugas #${task.id} "${task.title}".\n\nBrief: "${task.brief}"\nFormat terkunci: gambar vertikal 9:16 dengan caption\nTujuan: ${task.goal} • CTA terkunci: ${task.cta || "(ikuti pesan utama brief)"}\nBrand kantor: ${settings.brand ?? ""} • Audiens: ${settings.audience ?? ""} • Gaya: ${settings.style ?? ""}\nJudul final (sudah final, JANGAN diubah): ${bundle.productTitle}\nKeyword final (jangan diubah): ${bundle.productKeywords}\nDeskripsi/caption final (jangan diubah):\n${bundle.productDescription}\n${attachmentBlock ? `${attachmentBlock}\nBila ada gambar client lampiran yang relevan (produk/layanan/logo client), ambil isinya dengan action getTaskAttachmentContent (attachmentId sesuai daftar) dan pakai sebagai referensi visual/aset client apa adanya — logo client tidak digambar ulang/diubah, dan sumbernya ditandai; data bisnis dari dokumen client adalah sumber kebenaran, jangan mengarang di luarnya.\n` : ""}\n===== PROMPT GAMBAR FINAL (pakai persis ini sebagai prompt ke generator gambar; blok catatan revisi pemilik di awalnya adalah prioritas tertinggi yang mengalahkan storyboard) =====\n${imagePrompt}\n===== AKHIR PROMPT GAMBAR FINAL =====\n\nStoryboard lama dari tim (SUBORDINAT — hanya untuk konteks teks/hierarki; konsep visual apa pun di dalamnya yang bertentangan dengan blok catatan revisi pemilik di prompt final DIBATALKAN dan tidak boleh digambar; JANGAN sertakan storyboard ini ke generator gambar):\n${(visualStep?.output ?? "(tidak ada)").slice(0, 3000)}\n\n===== CHECKLIST QC VISUAL (wajib diperiksa per poin pada gambar hasil generate) =====\n${checklist.map((c, i) => `${i + 1}. ${c}`).join("\n")}\n===== AKHIR CHECKLIST QC =====\n\nCARA KERJA WAJIB:\n1. Generate SATU gambar portrait vertikal 9:16 memakai tool AI IMAGE GENERATION (media.generate_image) dengan PROMPT GAMBAR FINAL di atas persis (jangan melemahkan, meringkas, atau menghilangkan larangan apa pun di dalamnya). Produk final WAJIB hasil AI image generation berupa FOTOREALISTIK seperti foto asli hasil kamera (overlay teks poster navy-kuning di atas/di sekitar foto boleh, adegan utamanya harus foto). DILARANG KERAS menggambar/menyusun sendiri gambar finalnya dengan kode atau vektor deterministik (SVG, HTML/CSS, canvas, Python/PIL, komposit clip-art), dan dilarang gaya animasi/kartun/ilustrasi/render isometrik 3D — gaya-gaya itu sudah ditolak pemilik. Bila tool AI image generation tidak bisa dipakai sama sekali, JANGAN menggantinya dengan gambar kode; panggil reportProductFailure.\n2. BUKA DAN LIHAT gambar hasil generate itu sendiri secara visual. Nilai setiap poin checklist QC di atas lolos/gagal dengan jujur berdasarkan yang benar-benar terlihat di gambar (bukan berdasarkan prompt), catat bukti singkat per poin. Perhatikan khusus ejaan teks, jumlah panah, warna/gradasi panel, ada/tidaknya bayangan atau siluet daun, DAN poin fotorealisme: bila visual utama terlihat seperti animasi/kartun/ilustrasi/render isometrik 3D/clip-art/vektor datar (permukaan mulus seragam, outline gambar, shading kartun, proporsi miniatur) dan bukan foto asli hasil kamera, poin fotorealisme GAGAL walau semua poin teknis lolos. Band teks poster navy-kuning adalah overlay dan tidak menggagalkan poin ini.\n3. Bila ada poin yang gagal: produksi ulang gambarnya dengan AI image generation dan koreksi eksplisit untuk poin yang gagal itu (ulangi larangannya dengan tegas di prompt; untuk kegagalan fotorealisme, tegaskan FOTOREALISTIK seperti foto asli hasil kamera: rumah tinggal Indonesia nyata, cahaya matahari alami, tekstur nyata genteng/dinding/kaca, lingkungan perumahan nyata, depth of field dan bayangan fotografis, bukan animasi/kartun/ilustrasi/isometrik 3D/clip-art/vektor datar), lalu lihat dan nilai lagi. Maksimal 2 kali produksi ulang (total maksimal 3 percobaan). Berhenti begitu semua poin lolos.\n4. Simpan percobaan TERBAIK (poin gagal paling sedikit; bila seri, yang terakhir) ke file di ~/workspace/virtual-office-produk/tugas-${task.id}-gambar-${runId}.png (atau ekstensi sesuai format file hasil generate), lalu simpan kembali ke Space ini dengan memanggil action saveProductImage dengan argumen: taskId=${task.id}, runId="${runId}", imageBase64={"$file": "<path file gambar terbaik>"}, contentType sesuai file (mis. "image/png"), qcAttempts=<jumlah percobaan generate yang dilakukan, 1-3>, qcItems=[{"label": "<poin checklist>", "pass": true/false, "note": "<bukti singkat dari gambar>"}, ...] untuk SEMUA poin checklist dengan urutan dan label yang sama persis, qcFailed=[<label poin yang gagal>].\nServer yang menentukan status akhir dari laporan QC-mu: status "siap" hanya bila semua poin lolos; bila setelah maksimal 2 kali produksi ulang masih ada poin gagal, produk ditandai "perlu revisi" beserta daftar poin gagalnya — laporkan apa adanya, jangan mengklaim lolos.\nJangan memposting ke mana pun, jangan mengubah judul/keyword/deskripsi/CTA, dan jangan memanggil action produceProduct. Kalau produksi gambar gagal total (generator AI tidak bisa dipakai sama sekali — jangan pernah menggantinya dengan gambar kode/vektor), panggil action reportProductFailure dengan argumen taskId=${task.id}, runId="${runId}", dan error berisi alasan kegagalannya.`,
        {
          expectsAction: "saveProductImage",
          dedupeKey: `produk-gambar-${task.id}-${runId}`,
        },
      );
      if (!spawn.ok) {
        throw new Error(`Gagal memulai produksi gambar: ${spawn.error}`);
      }
      return { status: "proses" };
    }

    if (task.format === "teks") {
      await db
        .update(schema.tasks)
        .set({
          ...bundle,
          productStatus: "siap",
          productKind: "teks",
          productBlobKey: null,
          productContentType: "text/plain",
          productError: null,
          productAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(schema.tasks.id, task.id));
      if (oldBlobKey) {
        await ctx.blobs.delete(oldBlobKey).catch(() => undefined);
      }
      return { status: "siap" };
    }

    if (task.format === "landing") {
      // Persist title/keyword/meta first, then a background agent builds
      // the single-file HTML (a full page is too large for one inference
      // call — it timed out in testing) and saves it back through
      // saveProductLanding, where the server-side SEO QC gate
      // (LANDING_SEO_QC_CHECKLIST) decides siap / lolos_bersyarat /
      // perlu_revisi. The gate checklist is stored up front so the task
      // card shows it while production runs.
      await db
        .update(schema.tasks)
        .set({
          ...bundle,
          productStatus: "proses",
          productKind: "landing",
          productQcJson: JSON.stringify({
            status: "proses",
            attempts: 0,
            checkedAt: null,
            checklist: LANDING_SEO_QC_CHECKLIST,
            items: [],
            failed: [],
            placeholders: [],
          } satisfies ProductQc),
          updatedAt: new Date(),
        })
        .where(eq(schema.tasks.id, task.id));
      const landingMaterials = steps
        .filter((s) => s.output && s.name !== "Riset & Sudut Konten")
        .map((s) => `[${s.name}]\n${(s.output ?? "").slice(0, 4500)}`)
        .join("\n\n");
      const spawn = await ctx.agent.spawnTask(
        `Produksi LANDING PAGE FINAL untuk Virtual Office 3D, tugas #${task.id} "${task.title}".\n\nBrief: "${task.brief}"\nTujuan: ${task.goal} • CTA terkunci: ${task.cta || "(ikuti pesan utama brief)"}\nBrand kantor: ${settings.brand ?? ""} • Audiens: ${settings.audience ?? ""} • Gaya: ${settings.style ?? ""}\nTitle tag final: ${bundle.productTitle}\nKeyword: ${bundle.productKeywords}\nMeta description final: ${bundle.productDescription}\nArah desain final: ${meta.promptVisual}\n\nMateri final yang disetujui pemilik di review akhir (copy, arah desain, paket SEO, review):\n${landingMaterials}\n${attachmentBlock}\n\n${LANDING_STANDARDS}\n\n===== CHECKLIST GERBANG QC SEO SERVER (file finalmu diperiksa server poin per poin sebelum status siap; satu poin hilang = perlu_revisi dengan poin kurangnya disebut) =====\n${LANDING_SEO_QC_CHECKLIST.map((c, i) => `${i + 1}. ${c}`).join("\n")}\n===== AKHIR CHECKLIST GERBANG QC SEO =====\n\nTugasmu: tulis SATU file HTML landing page final yang mandiri dan siap pakai, hanya dari materi yang disetujui di atas dan dokumen client lampiran bila ada. Jaga file ringkas dan efisien: copy section padat mengikuti naskah, CSS seperlunya tanpa duplikasi, cepat dimuat di ponsel. Periksa sendiri file finalmu terhadap checklist gerbang QC SEO di atas sebelum menyimpan.\n\nKetentuan file: mulai dengan <!DOCTYPE html>, lalu komentar CHECKLIST SEBELUM PUBLISH yang menandai satu per satu setiap placeholder yang masih ada: slot gambar placeholder (id slotnya), placeholder data bisnis ([KOTA], [NAMA RENTAL], harga final, dll.), domain canonical contoh, og:image placeholder, nomor WhatsApp placeholder — placeholder boleh ada selama data asli belum diberikan, tapi produknya nanti berstatus lolos bersyarat/perlu data, bukan siap publish. <html lang="id">, charset utf-8, viewport width=device-width initial-scale=1, title tag dan meta description PERSIS seperti di atas, meta robots index,follow, canonical (domain asli dari brief/dokumen client bila ada; bila tidak ada pakai https://domain-bisnis-anda.com/ dan tandai di checklist), Open Graph LENGKAP (og:title, og:description, og:type website, og:url sama dengan canonical, og:image WAJIB) + Twitter card LENGKAP (twitter:card summary_large_image, twitter:title, twitter:description, twitter:image WAJIB) memakai title/description yang sama; og:image/twitter:image menunjuk foto asli client di domain asli bila ada, bila belum ada pakai placeholder terlabel https://domain-bisnis-anda.com/og-image.jpg dan tandai di checklist — tag-nya wajib ada. JSON-LD WAJIB DUA-DUANYA: (1) LocalBusiness atau subtype yang sesuai niche (mis. AutoRental untuk rental mobil, Restaurant, BeautySalon, ProfessionalService) berisi nama bisnis, areaServed, dan field lain HANYA dari data asli brief/dokumen client — data yang belum ada pakai placeholder terlabel yang sama persis seperti konten (mis. name "[NAMA RENTAL]", areaServed "[KOTA]") atau hilangkan field-nya dan catat di checklist; JANGAN PERNAH mengarang alamat, telepon, jam buka, harga, dan aggregateRating/review hanya dari data asli; (2) FAQPage berisi pertanyaan-jawaban FAQ nyata yang sama persis dengan section FAQ di halaman. Service/Offer JSON-LD tambahkan bila relevan (layanan/harga per item dari data asli/placeholder terlabel), bukan pengganti LocalBusiness+FAQPage. Seluruh CSS inline di <style> (design system dengan CSS variables), tanpa library/framework eksternal, tanpa foto eksternal/acak (visual memakai CSS, SVG inline ringan, dan gambar client lampiran). JavaScript seminimal mungkin dan JANGAN menulis JavaScript reveal/header sendiri: saat file disimpan, server menyuntikkan lapisan animasi kantor (paket animasi wajib di standar di atas) yang menjalankan hover, reveal on scroll stagger, hero bertahap, micro-interaction FAQ/CTA sticky, dan bayangan header. Halaman harus utuh dan semua konten terlihat tanpa JavaScript, jadi jangan pernah menyembunyikan konten di CSS awal (mis. opacity:0 menunggu JS). Section berurutan: header semantik yang sticky (position:sticky; top:0) dan ringkas, hero ditandai data-hero (satu H1 spesifik layanan+kota, subheadline, CTA tunggal, slot foto hero), layanan, keunggulan/bukti kepercayaan yang jujur, cara kerja/proses, FAQ (details/summary), CTA penutup + kontak, footer. Tandai elemen yang di-reveal saat scroll dengan data-reveal: heading section, kartu layanan/keunggulan, item proses, details FAQ, slot gambar pendukung, blok CTA penutup — kartu/item segrup harus berada dalam satu parent yang sama supaya stagger-nya berurutan, dan jangan menandai section pembungkus dan isinya sekaligus. CTA WhatsApp: bila nomor ada di brief/dokumen client pakai tautan https://wa.me/<nomor format internasional tanpa tanda +>; bila tidak ada, tautkan ke #kontak dan tulis placeholder yang ditandai jelas "[Ganti dengan nomor WhatsApp bisnis]" — jangan mengarang nomor. Tambahkan juga CTA WhatsApp sticky khusus mobile: <a class="cta-wa-sticky" href="...">Chat WhatsApp</a> sebelum </body>.\nSLOT GAMBAR: bila ada gambar client lampiran (gambar produk/layanan/logo, termasuk gambar hasil ekstrak PDF compro), pakai gambar itu sebagai aset visual asli menggantikan slot placeholder: ambil isinya dengan memanggil action getTaskAttachmentContent (attachmentId sesuai daftar lampiran di atas), sematkan sebagai data URI di src img (perkecil seperlunya supaya file tetap ringan), alt deskriptif menyebut produk/layanan client, TANPA atribut data-placeholder dan tanpa label placeholder untuk slot yang sudah terisi foto asli, dan catat sumbernya di komentar CHECKLIST SEBELUM PUBLISH (mis. "slot-hero: foto client dari lampiran #3"). Slot yang belum ada foto aslinya tetap placeholder berlabel. Sediakan minimal 3 slot (hero + 2 pendukung); slot placeholder memakai pola persis ini (sesuaikan id, rasio, alt, dan labelnya): <figure class="img-slot" data-placeholder="slot-hero"><img src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1200' height='900'%3E%3Crect width='1200' height='900' fill='%23dbe4ea'/%3E%3C/svg%3E" srcset="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1200' height='900'%3E%3Crect width='1200' height='900' fill='%23dbe4ea'/%3E%3C/svg%3E 1200w" sizes="(max-width: 640px) 100vw, 50vw" width="1200" height="900" alt="Deskripsi gambar yang seharusnya tampil di slot ini" loading="eager" fetchpriority="high" decoding="async"><figcaption class="img-slot-label">Placeholder slot-hero — wajib diganti foto/aset asli berlisensi sebelum publish</figcaption></figure>. Slot hero loading eager + fetchpriority high; semua slot di bawah fold loading="lazy" tanpa fetchpriority. CSS .img-slot mengunci aspect-ratio sesuai width/height, img width:100%, height:100%, object-fit:cover, latar skeleton statis atau pulse opacity halus dalam 150-600ms (mati saat prefers-reduced-motion), label placeholder selalu terlihat. Jangan mengarang harga, promo, testimoni, rating, jumlah pelanggan, alamat, atau klaim hasil. Bahasa Indonesia yang natural untuk calon pelanggan lokal, keyword layanan+kota mengalir wajar tanpa stuffing.\nANIMASI (paket wajib di standar di atas — lapisan animasinya disuntik server, bagianmu adalah hook + CSS yang patuh syarat): CSS yang kamu tulis hanya boleh mentransisikan/menganimasikan transform dan opacity dengan durasi 150-600ms — tidak ada transition box-shadow/background/border/width/height/margin/padding dan tidak ada animation lebih lama dari 600ms. Beri hover link navigasi/footer underline yang bergeser via pseudo-element transform scaleX, focus-visible yang jelas, dan state active untuk sentuhan; hover CTA/kartu, reveal stagger, hero bertahap, FAQ, CTA sticky slide-up, dan bayangan header dijalankan lapisan kantor dari hook data-hero/data-reveal/details/.cta-wa-sticky/header sticky yang kamu sediakan. Sertakan blok @media (prefers-reduced-motion: reduce) yang mematikan animasi/transisi CSS-mu sendiri. Animasi tidak boleh menggeser layout (CLS), menutupi konten, atau menghalangi klik.\nMOBILE: uji tampilan pada lebar 360-430px sebelum selesai — tanpa horizontal scroll, body minimal 16px, target sentuh minimal 44px, gambar tidak melebihi lebar layar, CTA sticky tidak menutupi konten, animasi tetap halus dan tidak menyebabkan horizontal scroll.\n\nSimpan file final ke ~/workspace/virtual-office-landing/tugas-${task.id}.html lalu simpan kembali ke Space ini dengan memanggil action saveProductLanding dengan argumen: taskId=${task.id}, htmlBase64={"$file": "<path file HTML final>"}. Server menjalankan gerbang QC SEO dan membalas statusnya: "siap" hanya bila semua poin lolos dan tidak ada placeholder data bisnis; "lolos_bersyarat" bila gerbang lolos tapi placeholder masih ada (itu benar selama data asli belum diberikan — jangan mengarang data untuk mengejar status siap); "perlu_revisi" beserta daftar poin yang gagal — bila itu terjadi, perbaiki poin yang disebut lalu simpan ulang, maksimal 2 kali perbaikan. Jangan memposting/mem-publish ke mana pun. Kalau produksi gagal total, panggil action reportProductFailure dengan argumen taskId=${task.id} dan error berisi alasan kegagalannya.`,
        {
          expectsAction: "saveProductLanding",
          dedupeKey: `produk-landing-${task.id}-${Date.now()}`,
        },
      );
      if (!spawn.ok) {
        throw new Error(`Gagal memulai produksi landing page: ${spawn.error}`);
      }
      return { status: "proses" };
    }

    // Video final: a background agent produces the actual video file from
    // the approved materials and saves it back through saveProductVideo.
    // /motion tasks (synced skill d03ab09) additionally carry the Gate 5
    // QC checklist + runId: the agent renders per the approved Gate 4
    // spec, scores every Gate 5 point on the rendered file, re-renders at
    // most twice on failure, and the server grants "siap" only when all
    // points pass (see saveProductVideo), else "perlu_revisi".
    const motion = isMotionTask(task);
    const motionRunId = motion
      ? `${Date.now()}-${hashText(`${task.id}:${task.title}:${bundle.productTitle}`)}`
      : "";
    await db
      .update(schema.tasks)
      .set({
        ...bundle,
        ...(motion
          ? {
              productStatus: "proses" as const,
              productKind: "video" as const,
              productQcJson: JSON.stringify({
                status: "proses",
                runId: motionRunId,
                attempts: 0,
                checkedAt: null,
                checklist: MOTION_QC_CHECKLIST,
                items: [],
                failed: [],
              } satisfies ProductQc),
            }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(schema.tasks.id, task.id));
    const scriptAndBoard = steps
      .filter((s) => s.output && (motion || s.name !== "Riset & Sudut Konten"))
      .map((s) => `[${s.name}]\n${(s.output ?? "").slice(0, 6000)}`)
      .join("\n\n");
    const spawn = await ctx.agent.spawnTask(
      motion
        ? `Produksi VIDEO /motion FINAL + GATE 5 QC untuk Virtual Office 3D, tugas #${task.id} "${task.title}".\n\nBrief: "${task.brief}"\nFormat terkunci: video /motion tersinkron skill ${MOTION_SKILL_VERSION} — spec kode intake yang terkunci di materi di bawah dan disetujui pemilik sebagai paket final di review akhir adalah hukumnya (format/panggung, engagement, durasi, palet, whiteboard, genre, gaya visual teknis, presenter, narasi, suara); jangan mengubahnya diam-diam.\nTujuan: ${task.goal} • CTA terkunci: ${task.cta || "(ikuti pesan utama brief)"}\nJudul final (sudah final, JANGAN diubah): ${bundle.productTitle}\nKeyword final (jangan diubah): ${bundle.productKeywords}\nDeskripsi/caption final (jangan diubah):\n${bundle.productDescription}\n\nIntake kode, Gate 1-4, caption (selesai otomatis antar karyawan berurutan), dan kunci Gate 5 yang disetujui pemilik di review akhir:\n${scriptAndBoard}\n\nRingkasan spec produksi final dari tim:\n${meta.promptVisual}\n\n${MOTION_STANDARDS}\n\n===== CHECKLIST GATE 5 FINAL QC (wajib diperiksa per poin pada file video jadi) =====\n${MOTION_QC_CHECKLIST.map((c, i) => `${i + 1}. ${c}`).join("\n")}\n===== AKHIR CHECKLIST GATE 5 =====\n\nCARA KERJA WAJIB:\n1. ASSET GATE DULU, render TERAKHIR: periksa ASSET-CHECKLIST dari Gate 3/Gate 4; setiap item BELUM (loop presenter, visual realistis per scene, ilustrasi flat-real transparan BERBEDA untuk tiap poin checklist, aset brand resmi, visual teknis/screenshot, VO per scene, SFX CC0, font) dibangun/diperoleh DAN diverifikasi (still read-back untuk aset visual, ffprobe untuk VO) SEBELUM render penuh. Loop presenter terkunci yang sudah ada dipakai ulang; hanya buat baru bila belum ada untuk varian itu. Aset topik wajib realistis rich painterly AI-generated — dilarang mengganti aset topik dengan gambar flat hasil kode/ikon flat. Bila aset wajib tidak bisa diperoleh (mis. aset brand resmi tidak ada), ikuti aturan skill (tipografi polos + tandai) atau laporkan kegagalan — jangan memalsukan aset.\n2. Produksi videonya mengikuti pipeline /motion (Remotion project yang sudah ada bila tersedia di workspace) persis spec Gate 4: kinetic typography, subtitle stiker kata-per-kata sinkron audio, presenter Jangkar loop teredam kanan-bawah dengan motion offset dari latar, parallax + satu cahaya kiri-atas, SFX CC0 di beat gerak di bawah narasi, checklist kartu melayang tanpa kotak luar dengan ilustrasi per poin berganti sinkron highlight (tanpa kotak panel), background bergerak eased (Ken Burns/parallax dua lapis/sparkle/light sweep), standar transisi scene (hard cut beat narasi, slide-push tutorial, zoom-through frontal, fade hanya outro, tanpa crossfade lambat), TANPA musik latar/BGM (di-skip dulu), delapan animation principles di tempatnya, frontal explanation zoom, HIDUP ambient + room tone. Durasi mengikuti spec kode 3 / panjang suara (default ±90 detik) — BUKAN klip generik ±10 detik. Suara mengikuti kode 10: rekaman pemilik bila tersedia; fallback TTS dinyatakan jujur, tidak pernah diklaim suara pemilik. DILARANG mengganti produksi /motion ini dengan satu klip video AI generik, slideshow gambar, atau video stok yang tidak mengikuti Gate 1-4.\n3. Sebelum render penuh: render still dari beberapa scene berbeda, baca balik untuk cek overlap kartu/caption/presenter, keterbacaan, dan safe zone; perbaiki overlap dengan menggeser caption/mengecilkan kartu, bukan mengecilkan subtitle di bawah ukuran terbaca.\n4. Render master sesuai spec format (default compose 720x1280, render scale 1,5 = 1080x1920 h264), verifikasi ffprobe (durasi, ukuran, stream audio), ekstrak frame/still dari file jadi dan TONTON/cek file-nya (termasuk cek muted 1x untuk HIDUP), lalu nilai SETIAP poin checklist Gate 5 di atas lolos/gagal dengan jujur berdasarkan file jadi (bukan berdasarkan niat/spec), catat bukti singkat per poin dan scene yang gagal.\n5. Bila ada poin gagal: perbaiki scene yang gagal dan render ulang, lalu cek lagi. Maksimal 2 kali render ulang (total maksimal 3 percobaan). Berhenti begitu semua poin lolos.\n6. Simpan percobaan TERBAIK (poin gagal paling sedikit; bila seri, yang terakhir) ke file di ~/workspace/virtual-office-produk/tugas-${task.id}-motion-${motionRunId}.mp4, lalu simpan kembali ke Space ini dengan memanggil action saveProductVideo dengan argumen: taskId=${task.id}, runId="${motionRunId}", videoBase64={"$file": "<path file video terbaik>"}, contentType="video/mp4", qcAttempts=<jumlah percobaan render yang dilakukan, 1-3>, qcItems=[{"label": "<poin checklist Gate 5>", "pass": true/false, "note": "<bukti singkat dari file jadi>"}, ...] untuk SEMUA poin checklist dengan urutan dan label yang sama persis, qcFailed=[<label poin yang gagal>].\nServer yang menentukan status akhir dari laporan Gate 5-mu: status "siap" hanya bila semua poin lolos; bila setelah maksimal 2 kali render ulang masih ada poin gagal, produk ditandai "perlu revisi" beserta poin gagalnya — laporkan apa adanya, jangan mengklaim lolos.\nJangan memposting/mengirim ke mana pun (pilihan Kirim ke Paham60Detik / Kirim ke Roblox / Jangan kirim adalah keputusan pemilik setelah video jadi), jangan mengubah judul/keyword/deskripsi/CTA/spec kode, dan jangan memanggil action produceProduct. Kalau produksi /motion gagal total (mis. pipeline render/aset wajib/suara tidak bisa dipakai sama sekali — jangan pernah menggantinya dengan klip generik/slideshow), panggil action reportProductFailure dengan argumen taskId=${task.id}, runId="${motionRunId}", dan error berisi alasan kegagalannya.`
        : `Produksi VIDEO FINAL untuk Virtual Office 3D, tugas #${task.id} "${task.title}".\n\nBrief: "${task.brief}"\nFormat terkunci: video pendek vertikal 9:16, model gaya ${task.videoModel}\nTujuan: ${task.goal} • CTA terkunci: ${task.cta || "(ikuti pesan utama brief)"}\nJudul final: ${bundle.productTitle}\n\nNaskah, storyboard, caption, dan review final yang SUDAH disetujui pemilik di review akhir:\n${scriptAndBoard}\n\nPrompt visual final dari tim produksi:\n${meta.promptVisual}\n${attachmentBlock ? `${attachmentBlock}\nBila ada gambar client lampiran yang relevan (produk/layanan/logo client), ambil isinya dengan action getTaskAttachmentContent (attachmentId sesuai daftar) dan pakai sebagai aset/referensi client apa adanya dengan sumber ditandai; data bisnis dari dokumen client adalah sumber kebenaran.\n` : ""}\nTugasmu: hasilkan SATU file video final vertikal 9:16 (sekitar 10 detik) yang mengikuti storyboard dan naskah final di atas persis — hook tampil di detik-detik pertama dengan ejaan teks yang sama, adegan berurutan sesuai storyboard, CTA terkunci tampil/disebut di penutup. Jangan mengarang angka, harga, testimoni, logo merek, atau klaim yang tidak ada di materi. Jangan memposting ke mana pun.\n\nSetelah file video final jadi, simpan kembali ke Space ini dengan memanggil action saveProductVideo dengan argumen: taskId=${task.id}, videoBase64={"$file": "<path file video final>"}, contentType="video/mp4". Kalau produksi video gagal total, panggil action reportProductFailure dengan argumen taskId=${task.id} dan error berisi alasan kegagalannya.`,
      {
        expectsAction: "saveProductVideo",
        dedupeKey: motion
          ? `produk-motion-${task.id}-${motionRunId}`
          : `produk-video-${task.id}-${Date.now()}`,
      },
    );
    if (!spawn.ok) {
      throw new Error(`Gagal memulai produksi video: ${spawn.error}`);
    }
    return { status: "proses" };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await db
      .update(schema.tasks)
      .set({
        productStatus: "gagal",
        productError: message,
        updatedAt: new Date(),
      })
      .where(eq(schema.tasks.id, task.id));
    return { status: "gagal", error: message };
  }
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

export const Actions = {
  getState: defineAction({
    description:
      "Loads the whole office state: employees, tasks with production steps (auto-advancing between employees after Gas Kerjakan, owner approval only at the final review), recent chat messages, and office settings.",
    request: z.object({}),
    response: stateResponse,
    async handler(ctx): Promise<z.infer<typeof stateResponse>> {
      const db = ctx.db<typeof schema>();
      await ensureSeeded(db);

      const empRows = await db
        .select()
        .from(schema.employees)
        .orderBy(asc(schema.employees.id));
      const empById = new Map(empRows.map((e) => [e.id, e]));

      const taskRows = await db
        .select()
        .from(schema.tasks)
        .orderBy(desc(schema.tasks.id))
        .limit(30);
      const stepRows = await db
        .select()
        .from(schema.taskSteps)
        .orderBy(asc(schema.taskSteps.stepIndex));
      const attachmentRows = await db
        .select()
        .from(schema.taskAttachments)
        .orderBy(asc(schema.taskAttachments.id));

      const msgRows = await db
        .select()
        .from(schema.messages)
        .orderBy(desc(schema.messages.id))
        .limit(80);

      const settingRows = await db.select().from(schema.settings);
      const settings: Record<string, string> = { ...DEFAULT_SETTINGS };
      for (const row of settingRows) {
        if (row.key !== "memory_seed_v1" && row.key !== "motion_sync_d7fadd8_v1" && row.key !== "motion_sync_d03ab09_v1" && row.key !== "auto_flow_final_only_v1" && row.key !== "landing_seo_gate_v1" && !row.key.startsWith("step_claim_"))
        settings[row.key] = row.value;
      }

      // Compact memory summary per employee (counts + latest few entries),
      // so getState stays lean no matter how much history accumulates.
      const countRows = (await db.all(
        sql`SELECT employee_id AS employeeId, category, COUNT(*) AS n FROM employee_memories GROUP BY employee_id, category`,
      )) as { employeeId: number; category: string; n: number }[];
      const countsByEmp = new Map<number, Record<string, number>>();
      for (const row of countRows) {
        const counts = countsByEmp.get(row.employeeId) ?? {};
        counts[row.category] = Number(row.n);
        countsByEmp.set(row.employeeId, counts);
      }
      const latestByEmp = new Map<
        number,
        (typeof schema.employeeMemories.$inferSelect)[]
      >();
      for (const e of empRows) {
        latestByEmp.set(
          e.id,
          await db
            .select()
            .from(schema.employeeMemories)
            .where(eq(schema.employeeMemories.employeeId, e.id))
            .orderBy(desc(schema.employeeMemories.id))
            .limit(8),
        );
      }

      return {
        employees: empRows.map((e) => ({
          id: e.id,
          name: e.name,
          role: e.role,
          presetKey: e.presetKey,
          focus: e.focus,
          traits: e.traits,
          catchphrase: e.catchphrase,
          skills: e.skills,
          muslim: e.muslim,
          zone: e.zone,
          bedNumber: e.bedNumber,
          color: e.color,
          status: e.status,
          currentTaskId: e.currentTaskId,
          memoryCount: Object.values(countsByEmp.get(e.id) ?? {}).reduce(
            (a, b) => a + b,
            0,
          ),
          memoryCounts: countsByEmp.get(e.id) ?? {},
          latestMemories: (latestByEmp.get(e.id) ?? []).map((m) => ({
            id: m.id,
            category: m.category,
            text: m.text,
            source: m.source,
            taskId: m.taskId,
            createdAt: m.createdAt.toISOString(),
          })),
        })),
        tasks: await Promise.all(
          taskRows.map(async (t) => ({
            id: t.id,
            title: t.title,
            brief: t.brief,
            format: t.format,
            goal: t.goal,
            videoModel: t.videoModel,
            cta: t.cta,
            status: t.status,
            currentStep: t.currentStep,
            packageJson: t.packageJson,
            productStatus: t.productStatus,
            productKind: t.productKind,
            productUrl: t.productBlobKey
              ? await ctx.blobs.getUrl(t.productBlobKey)
              : null,
            productContentType: t.productContentType,
            productTitle: t.productTitle,
            productKeywords: t.productKeywords,
            productDescription: t.productDescription,
            productError: t.productError,
            productAt: t.productAt ? t.productAt.toISOString() : null,
            productRevisionNote: t.productRevisionNote,
            productQc: (() => {
              const qc = parseProductQc(t.productQcJson);
              if (!qc) return null;
              const { runId: _runId, ...rest } = qc;
              return { ...rest, placeholders: qc.placeholders ?? [] };
            })(),
            createdAt: t.createdAt.toISOString(),
            steps: stepRows
              .filter((s) => s.taskId === t.id)
              .map((s) => ({
                id: s.id,
                stepIndex: s.stepIndex,
                name: s.name,
                employeeId: s.employeeId,
                employeeName: s.employeeId
                  ? (empById.get(s.employeeId)?.name ?? null)
                  : null,
                status: s.status,
                output: s.output,
              })),
            attachments: await Promise.all(
              attachmentRows
                .filter((a) => a.taskId === t.id)
                .map(async (a) => ({
                  id: a.id,
                  fileName: a.fileName,
                  contentType: a.contentType,
                  sizeBytes: a.sizeBytes,
                  kind: a.kind,
                  sourceAttachmentId: a.sourceAttachmentId,
                  url: a.blobKey ? await ctx.blobs.getUrl(a.blobKey) : null,
                  extractedChars: a.extractedText?.length ?? 0,
                  textPreview: a.extractedText
                    ? a.extractedText.slice(0, 600)
                    : null,
                  pageCount: a.pageCount,
                  createdAt: a.createdAt.toISOString(),
                })),
            ),
          })),
        ),
        messages: msgRows
          .slice()
          .reverse()
          .map((m) => ({
            id: m.id,
            sender: m.sender,
            employeeId: m.employeeId,
            employeeName: m.employeeId
              ? (empById.get(m.employeeId)?.name ?? null)
              : null,
            employeeColor: m.employeeId
              ? (empById.get(m.employeeId)?.color ?? null)
              : null,
            text: m.text,
            taskId: m.taskId,
            createdAt: m.createdAt.toISOString(),
          })),
        settings,
        presets: ROLE_PRESETS.map((p) => ({
          key: p.key,
          role: p.role,
          focus: p.focus,
          traits: p.traits,
          catchphrase: p.catchphrase,
          skills: p.skills,
          zone: p.zone,
          color: p.color,
        })),
        videoModels: VIDEO_MODELS,
      };
    },
  }),

  updateSettings: defineAction({
    description: "Updates the office identity settings (brand, niche, audience, style, channel).",
    request: z.object({
      brand: z.string().trim().min(1).max(80),
      niche: z.string().trim().max(160),
      audience: z.string().trim().max(160),
      style: z.string().trim().max(120),
      channel: z.string().trim().max(120),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      await ensureSeeded(db);
      for (const [key, value] of Object.entries(args)) {
        await db
          .insert(schema.settings)
          .values({ key, value })
          .onConflictDoUpdate({
            target: schema.settings.key,
            set: { value },
          });
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addEmployee: defineAction({
    description:
      "Adds an employee (from a role preset or manual), auto-assigning the next free Mess bed number.",
    request: z.object({
      name: z.string().trim().min(1).max(60),
      presetKey: z.string().max(40).default("custom"),
      role: z.string().trim().min(1).max(80),
      focus: z.string().trim().max(300).default(""),
      traits: z.string().trim().max(200).default(""),
      catchphrase: z.string().trim().max(200).default(""),
      skills: z.string().trim().max(400).default(""),
      muslim: z.boolean().default(true),
      zone: z
        .enum(["kantor", "meeting", "pantry", "mess", "parkir", "lapangan"])
        .default("kantor"),
      color: z.string().max(20).default("#f26b1d"),
    }),
    response: z.object({ id: z.number(), bedNumber: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await ensureSeeded(db);
      const all = await db.select().from(schema.employees);
      const usedBeds = new Set(
        all.map((e) => e.bedNumber).filter((b): b is number => b != null),
      );
      let bed = 1;
      while (usedBeds.has(bed)) bed += 1;
      const inserted = await db
        .insert(schema.employees)
        .values({
          name: args.name,
          role: args.role,
          presetKey: args.presetKey,
          focus: args.focus,
          traits: args.traits,
          catchphrase: args.catchphrase,
          skills: args.skills,
          muslim: args.muslim,
          zone: args.zone,
          bedNumber: bed,
          color: args.color,
          status: "idle",
        })
        .returning({ id: schema.employees.id });
      const row = inserted[0];
      if (!row) throw new Error("Gagal menambah karyawan.");
      // New hires start with a seeded brain: jobdesc rules + owner rules.
      await seedEmployeeMemories(
        db,
        {
          id: row.id,
          name: args.name,
          role: args.role,
          presetKey: args.presetKey,
          focus: args.focus,
          skills: args.skills,
        },
        false,
      );
      await addMessage(db, {
        sender: "system",
        text: `${args.name} (${args.role}) bergabung dengan tim. Tempat tidur Mess nomor ${bed} sudah disiapkan.`,
      });
      ctx.invalidateQueries();
      return { id: row.id, bedNumber: bed };
    },
  }),

  updateEmployee: defineAction({
    description: "Edits one employee's card (name, role details, work zone, color).",
    request: z.object({
      id: z.number().int().positive(),
      name: z.string().trim().min(1).max(60),
      role: z.string().trim().min(1).max(80),
      focus: z.string().trim().max(300),
      traits: z.string().trim().max(200),
      catchphrase: z.string().trim().max(200),
      skills: z.string().trim().max(400),
      muslim: z.boolean(),
      zone: z.enum(["kantor", "meeting", "pantry", "mess", "parkir", "lapangan"]),
      color: z.string().max(20),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.employees)
        .set({
          name: args.name,
          role: args.role,
          focus: args.focus,
          traits: args.traits,
          catchphrase: args.catchphrase,
          skills: args.skills,
          muslim: args.muslim,
          zone: args.zone,
          color: args.color,
        })
        .where(eq(schema.employees.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteEmployee: defineAction({
    description: "Removes an employee from the office.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.employees)
        .where(eq(schema.employees.id, args.id))
        .limit(1);
      const emp = rows[0];
      if (emp) {
        // Only this employee's own memories go with them.
        await db
          .delete(schema.employeeMemories)
          .where(eq(schema.employeeMemories.employeeId, args.id));
        await db
          .delete(schema.employees)
          .where(eq(schema.employees.id, args.id));
        await addMessage(db, {
          sender: "system",
          text: `${emp.name} (${emp.role}) keluar dari tim. Tempat tidur Mess nomor ${emp.bedNumber ?? "-"} dikosongkan.`,
        });
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  sendChat: defineAction({
    description:
      "Sends the owner's chat message to one employee and returns that employee's in-persona reply.",
    request: z.object({
      employeeId: z.number().int().positive(),
      text: z.string().trim().min(1).max(1000),
    }),
    response: z.object({ reply: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await ensureSeeded(db);
      const rows = await db
        .select()
        .from(schema.employees)
        .where(eq(schema.employees.id, args.employeeId))
        .limit(1);
      const emp = rows[0];
      if (!emp) throw new Error("Karyawan tidak ditemukan.");

      await addMessage(db, {
        sender: "owner",
        employeeId: emp.id,
        text: args.text,
      });

      const settingRows = await db.select().from(schema.settings);
      const settings: Record<string, string> = { ...DEFAULT_SETTINGS };
      for (const row of settingRows) settings[row.key] = row.value;

      const recent = await db
        .select()
        .from(schema.messages)
        .where(eq(schema.messages.employeeId, emp.id))
        .orderBy(desc(schema.messages.id))
        .limit(8);
      const history = recent
        .slice()
        .reverse()
        .map(
          (m) =>
            `${m.sender === "owner" ? "Pemilik" : emp.name}: ${m.text}`,
        )
        .join("\n");

      const memories = await loadMemoriesForPrompt(db, emp.id);
      const reply = await ctx.inference.complete(
        `Pemilik kantor berkata kepadamu: "${args.text}"\n\nRiwayat percakapan terakhir:\n${history}\n\nBalas sebagai ${emp.name} dalam 1-3 kalimat singkat, Bahasa Indonesia santai tapi sopan, sesuai persona dan peranmu. Kamu boleh menyebut pekerjaan/pelajaran lamamu sendiri kalau memang tercatat di memorimu, tapi jangan mengarang memori yang tidak ada di daftar, dan jangan mengklaim catatan pribadi karyawan lain sebagai milikmu. Kalau pemilik memberi brief konten baru, tanggapi dengan antusias tapi ingatkan bahwa pekerjaan baru mulai setelah kartu RENCANA disetujui lewat tombol Gas Kerjakan; setelah itu langkah antara lanjut otomatis antar karyawan dan rantai hanya berhenti di review final untuk persetujuan pemilik — jangan mengklaim sudah mengerjakan atau memposting apa pun. Jangan mengarang angka, harga, atau metrik.`,
        {
          system: `Kamu adalah karyawan AI di kantor virtual kreator konten "${settings.brand}" (niche: ${settings.niche}; audiens: ${settings.audience}; gaya: ${settings.style}; kanal utama: ${settings.channel}). ${personaLine(emp)} Balasanmu harus berasal dari penalaranmu sendiri sesuai persona ini.${memoryPromptBlock(emp.name, memories)}`,
          schema: z.string(),
          timeout_secs: 60,
        },
      );

      await addMessage(db, {
        sender: "employee",
        employeeId: emp.id,
        text: reply,
      });
      ctx.invalidateQueries();
      return { reply };
    },
  }),

  createPlan: defineAction({
    description:
      "Creates a content task that stops at a RENCANA card with locked choices; no work starts until Gas Kerjakan, after which intermediate steps advance automatically between employees and only the final review stops for owner approval. Video /motion tasks get the synced skill d03ab09 pipeline: intake kode 1-10, Gate 1 Story, Gate 2 Character, Gate 3 Storyboard + Asset Checklist, Gate 4 Production Spec, caption package, Review Akhir CEO kunci Gate 5 QC.",
    request: z.object({
      brief: z.string().trim().min(3).max(1000),
      format: z.enum(["teks", "gambar", "video", "landing"]),
      goal: z.enum(["Reach", "Relate", "Revenue"]),
      videoModel: z.string().max(40).default(""),
      cta: z.string().trim().max(200).default(""),
    }),
    response: z.object({ taskId: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await ensureSeeded(db);
      if (args.format === "video" && !args.videoModel) {
        throw new Error(
          "Pilih dulu model video-nya — pekerjaan video tidak dibuat sebelum modelnya dikunci.",
        );
      }
      const title =
        args.brief.length > 64
          ? `${args.brief.slice(0, 64).trimEnd()}…`
          : args.brief;
      const inserted = await db
        .insert(schema.tasks)
        .values({
          title,
          brief: args.brief,
          format: args.format,
          goal: args.goal,
          videoModel: args.format === "video" ? args.videoModel : "",
          cta: args.cta,
          status: "rencana",
          currentStep: 0,
        })
        .returning({ id: schema.tasks.id });
      const task = inserted[0];
      if (!task) throw new Error("Gagal membuat rencana.");

      // Landing pages use the hybrid design model: the visual step belongs
      // to the designer (Alya), who researches niche design references
      // before setting the per-page style direction. /motion tasks follow
      // the synced skill pipeline (intake kode -> Gate 1-4 -> caption ->
      // kunci Gate 5 QC); every other format keeps the generic pipeline.
      const pipeline = isMotionTask(args)
        ? MOTION_PIPELINE
        : args.format === "landing"
          ? PIPELINE.map((s, i) =>
              i === 2
                ? { name: "Visual & Arah Desain", presetKey: "desainer" }
                : s,
            )
          : PIPELINE;
      for (const [i, step] of pipeline.entries()) {
        const owner = await employeeByPreset(db, step.presetKey);
        await db.insert(schema.taskSteps).values({
          taskId: task.id,
          stepIndex: i,
          name: step.name,
          employeeId: owner?.id ?? null,
          status: "menunggu",
        });
      }

      const ceo = await employeeByPreset(db, "ceo");
      const formatLabel =
        args.format === "video"
          ? `Video (${args.videoModel})`
          : args.format === "gambar"
            ? "Gambar + caption"
            : args.format === "landing"
              ? "Landing Page (HTML siap pakai)"
              : "Teks saja";
      await addMessage(db, {
        sender: "employee",
        employeeId: ceo?.id ?? null,
        taskId: task.id,
        text: `RENCANA baru masuk: "${title}". Pilihan terkunci — Format: ${formatLabel} • Tujuan: ${args.goal}${args.cta ? ` • CTA: ${args.cta}` : ""}.${isMotionTask(args) ? ` Tugas /motion ini mengikuti skill tersinkron ${MOTION_SKILL_VERSION}: intake kode 1-10 lalu Gate 1-5 berurutan, gate antara jalan otomatis antar karyawan, dan video jadi wajib lolos QC Gate 5 sebelum statusnya siap.` : ""} Tim belum bergerak; menunggu kamu ketuk Gas Kerjakan. Setelah itu langkah antara lanjut otomatis antar karyawan dan rantai berhenti di review final aja.`,
      });
      ctx.invalidateQueries();
      return { taskId: task.id };
    },
  }),

  gasKerjakan: defineAction({
    description:
      "Owner approval that starts a RENCANA task (or resumes a held one): the CEO delegates the current step and its owner starts working; from there intermediate steps advance automatically between employees and only the final review stops for owner approval.",
    request: z.object({ taskId: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.tasks)
        .where(eq(schema.tasks.id, args.taskId))
        .limit(1);
      const task = rows[0];
      if (!task) throw new Error("Tugas tidak ditemukan.");
      if (task.status !== "rencana" && task.status !== "ditahan") {
        throw new Error("Tugas ini tidak sedang menunggu Gas Kerjakan.");
      }
      await db
        .update(schema.tasks)
        .set({ status: "berjalan", updatedAt: new Date() })
        .where(eq(schema.tasks.id, task.id));

      const steps = await db
        .select()
        .from(schema.taskSteps)
        .where(eq(schema.taskSteps.taskId, task.id))
        .orderBy(asc(schema.taskSteps.stepIndex));
      const step = steps[task.currentStep];
      // Resuming a task held at the final review keeps that review
      // waiting for the owner instead of regenerating the final step.
      if (step && step.status !== "menunggu_review") {
        await db
          .update(schema.taskSteps)
          .set({ status: "proses", updatedAt: new Date() })
          .where(eq(schema.taskSteps.id, step.id));
        if (step.employeeId) {
          await setEmployeeStatus(db, step.employeeId, "working", task.id);
        }
      }
      const ceo = await employeeByPreset(db, "ceo");
      const ownerName = step?.employeeId
        ? ((await db
            .select()
            .from(schema.employees)
            .where(eq(schema.employees.id, step.employeeId))
            .limit(1))[0]?.name ?? "")
        : "";
      await addMessage(db, {
        sender: "employee",
        employeeId: ceo?.id ?? null,
        taskId: task.id,
        text:
          step?.status === "menunggu_review"
            ? `Gas! "${task.title}" lanjut lagi dan langsung berhenti di review finalmu — tinggal kamu pilih OK Lanjut, Revisi, Ulangi, atau Tahan Dulu.`
            : `Gas! Rencana "${task.title}" jalan. Langkah ${task.currentStep === 0 ? "pertama" : "berikutnya"} — ${step?.name ?? "Riset"} — gue delegasikan ke ${ownerName}. Setelah ini tim lanjut otomatis antar karyawan, berhenti di review final aja.`,
      });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  submitStep: defineAction({
    description:
      "Runs the current step: its employee produces the real deliverable, then the chain advances AUTOMATICALLY to the next employee with no owner approval in between (owner rule 2026-12-13). Only the final step (Review Akhir CEO) stops as menunggu_review for the owner's approval. Call repeatedly to run the chain to the final review; the response says whether the final review was reached. A legacy intermediate step still waiting in menunggu_review is auto-advanced first, then the next step runs.",
    request: z.object({ taskId: z.number().int().positive() }),
    response: z.object({
      ok: z.literal(true),
      stepName: z.string(),
      employeeName: z.string(),
      isFinalReview: z.boolean(),
      nextStepName: z.string().nullable(),
    }),
    async handler(
      ctx,
      args,
    ): Promise<{
      ok: true;
      stepName: string;
      employeeName: string;
      isFinalReview: boolean;
      nextStepName: string | null;
    }> {
      const db = ctx.db<typeof schema>();
      const loadTaskAndSteps = async () => {
        const taskRows = await db
          .select()
          .from(schema.tasks)
          .where(eq(schema.tasks.id, args.taskId))
          .limit(1);
        const loadedTask = taskRows[0];
        if (!loadedTask) throw new Error("Tugas tidak ditemukan.");
        const loadedSteps = await db
          .select()
          .from(schema.taskSteps)
          .where(eq(schema.taskSteps.taskId, loadedTask.id))
          .orderBy(asc(schema.taskSteps.stepIndex));
        return { task: loadedTask, steps: loadedSteps };
      };
      let { task, steps } = await loadTaskAndSteps();
      if (task.status !== "berjalan") {
        throw new Error("Tugas tidak sedang berjalan.");
      }
      let step = steps[task.currentStep];

      // Legacy intermediate stop (from before the auto-flow rule): an
      // intermediate step sitting in menunggu_review no longer waits for
      // the owner — it completes and hands over automatically, then this
      // same call runs the next employee's step. No owner-verdict memory
      // is distilled here: this is not an owner approval.
      if (
        step &&
        step.status === "menunggu_review" &&
        task.currentStep < steps.length - 1
      ) {
        const legacyStep = step;
        const next = steps[task.currentStep + 1];
        await db
          .update(schema.taskSteps)
          .set({ status: "selesai", updatedAt: new Date() })
          .where(eq(schema.taskSteps.id, legacyStep.id));
        if (legacyStep.employeeId) {
          await setEmployeeStatus(db, legacyStep.employeeId, "idle", null);
        }
        await db
          .update(schema.tasks)
          .set({ currentStep: task.currentStep + 1, updatedAt: new Date() })
          .where(eq(schema.tasks.id, task.id));
        if (next) {
          await db
            .update(schema.taskSteps)
            .set({ status: "proses", updatedAt: new Date() })
            .where(eq(schema.taskSteps.id, next.id));
          if (next.employeeId) {
            await setEmployeeStatus(db, next.employeeId, "working", task.id);
          }
        }
        const ceo = await employeeByPreset(db, "ceo");
        await addMessage(db, {
          sender: "employee",
          employeeId: ceo?.id ?? null,
          taskId: task.id,
          text: `Langkah "${legacyStep.name}" lanjut otomatis ke ${next?.name ?? "langkah berikutnya"} — sekarang antar karyawan tidak berhenti menunggu approval, berhenti di review final aja.`,
        });
        ({ task, steps } = await loadTaskAndSteps());
        step = steps[task.currentStep];
      }

      if (!step || step.status !== "proses") {
        if (step?.status === "menunggu_review") {
          throw new Error(
            "Review final sudah menunggu persetujuanmu — rantai berhenti di sini sampai kamu pilih OK Lanjut, Revisi, Ulangi, atau Tahan Dulu.",
          );
        }
        throw new Error("Tidak ada langkah yang sedang diproses.");
      }
      const isFinal = task.currentStep >= steps.length - 1;
      const nextStep = steps[task.currentStep + 1] ?? null;
      const empRows = step.employeeId
        ? await db
            .select()
            .from(schema.employees)
            .where(eq(schema.employees.id, step.employeeId))
            .limit(1)
        : [];
      const emp = empRows[0];
      if (!emp) throw new Error("Penanggung jawab langkah tidak ditemukan.");

      // Claim the step before generating so the UI chain runner and the
      // background always-on worker can never generate the same step
      // twice. The claim lives in settings (step_claim_<id> = start time);
      // a claim older than 4 minutes is stale (generation itself is
      // capped well below that) and may be taken over, so a crashed run
      // never wedges the chain.
      const claimKey = `step_claim_${step.id}`;
      const claimValue = `${Date.now()}-${hashText(`${step.id}:${Date.now()}:${Math.random()}`)}`;
      const existingClaim = (
        await db
          .select()
          .from(schema.settings)
          .where(eq(schema.settings.key, claimKey))
          .limit(1)
      )[0];
      let claimed = false;
      if (existingClaim) {
        const claimedAt = Number(existingClaim.value.split("-")[0]);
        if (Number.isFinite(claimedAt) && Date.now() - claimedAt < 240_000) {
          throw new Error(
            "Langkah ini sedang dikerjakan tim (proses lain jalan duluan) — tunggu sebentar lalu cek lagi kartu tugasnya.",
          );
        }
        const taken = await db
          .update(schema.settings)
          .set({ value: claimValue })
          .where(
            and(
              eq(schema.settings.key, claimKey),
              eq(schema.settings.value, existingClaim.value),
            ),
          )
          .returning({ key: schema.settings.key });
        claimed = taken.length > 0;
      } else {
        const inserted = await db
          .insert(schema.settings)
          .values({ key: claimKey, value: claimValue })
          .onConflictDoNothing()
          .returning({ key: schema.settings.key });
        claimed = inserted.length > 0;
      }
      if (!claimed) {
        throw new Error(
          "Langkah ini sedang dikerjakan tim (proses lain jalan duluan) — tunggu sebentar lalu cek lagi kartu tugasnya.",
        );
      }
      const releaseClaim = async () => {
        await db
          .delete(schema.settings)
          .where(
            and(
              eq(schema.settings.key, claimKey),
              eq(schema.settings.value, claimValue),
            ),
          );
      };

      const priorOutputs = steps
        .filter((s) => s.stepIndex < step.stepIndex && s.output)
        .map((s) => `[${s.name}] ${s.output}`)
        .join("\n\n");

      const outputSchema = z.object({
        hasil: z
          .string()
          .describe(
            "Hasil kerja lengkap langkah ini dalam Bahasa Indonesia, cukup final untuk langsung dipakai langkah berikutnya (langkah antara lanjut otomatis antar karyawan; pemilik menilai keseluruhan di review final). Untuk naskah: tulis hook, isi, dan penutup CTA. Untuk storyboard: daftar adegan bernomor dengan visual, teks layar, dan timing — cukup detail untuk langsung diproduksi jadi gambar/video final. Untuk caption: judul posting final + keyword + deskripsi/caption final siap salin + hashtag. Untuk riset: sinyal tren dan 3 sudut konten. Untuk review CEO: ringkasan cek kualitas dan kesiapan produksi produk jadi. Untuk tugas /motion: hasil langkah ini adalah deliverable gate-nya persis (intake kode / Gate 1 story+naskah / Gate 2 character+presenter / Gate 3 storyboard+asset checklist / Gate 4 production spec / caption paket posting / kunci Gate 5 QC) dengan semua unsur wajibnya, status aset ADA/BELUM ditulis jujur.",
          ),
        laporan: z
          .string()
          .describe(
            isFinal
              ? "Laporan singkat 1-2 kalimat ke pemilik bahwa review final sudah siap diperiksa dan rantai berhenti menunggu persetujuannya (OK Lanjut / Revisi / Ulangi / Tahan Dulu), sesuai persona."
              : `Laporan singkat 1-2 kalimat sesuai persona bahwa langkah ini beres dan lanjut otomatis ke karyawan berikutnya (${nextStep?.name ?? "langkah berikutnya"}) tanpa menunggu approval pemilik; rantai baru berhenti di review final.`,
          ),
      });

      const formatLabel = isMotionTask(task)
        ? `video /motion tersinkron skill ${MOTION_SKILL_VERSION} (format/panggung mengikuti spec kode intake yang terkunci; default vertikal 9:16 master 1080x1920)`
        : task.format === "video"
          ? `video pendek vertikal 1080x1920, model ${task.videoModel}`
          : task.format === "gambar"
            ? "gambar dengan caption"
            : task.format === "landing"
              ? "landing page website UMKM — satu file HTML mandiri siap pakai"
              : "teks saja";
      const landingStepGuide =
        task.format === "landing"
          ? `\n\nIni produk LANDING PAGE model hibrida dengan GERBANG QC SEO server-side dan dokumen client sebagai sumber data. Sesuaikan langkahmu: Riset = intent pencarian lokal (layanan + kota), keyword utama/turunan, sudut penawaran, dan INVENTARIS DATA BISNIS: data asli yang tersedia dari brief + dokumen client lampiran (compro PDF/gambar produk adalah sumber kebenaran nama bisnis, kota, alamat, WhatsApp, jam operasional, layanan, harga — tandai sumbernya) vs data yang belum tersedia yang akan jadi placeholder terlabel ([KOTA], [NAMA RENTAL], harga final, domain) — jangan mengarang alamat/telepon/harga/rating. Naskah = copy final per section (satu H1 hero layanan+kota, subheadline, CTA tunggal, layanan, keunggulan jujur, cara kerja, FAQ nyata yang sama persis dengan bahan JSON-LD FAQPage wajib, CTA penutup) memakai data asli dari dokumen client dan placeholder terlabel yang konsisten persis sama untuk yang belum ada. Visual & Arah Desain (Alya, desainer) = WAJIB mulai dari riset referensi desain internet berdasarkan niche klien dari hasil pencarian yang disediakan di bawah: catat sumber referensinya (nama + URL persis dari hasil pencarian), ambil pola layout/warna/tipografi yang cocok untuk niche itu tanpa menyalin desain, aset, atau brand orang lain, lalu gabungkan dengan design system khas BungRahman menjadi arah gaya landing page ini (palet final, tipografi, spacing, komponen, tata letak mobile-first) termasuk rencana paket animasi wajibnya (hover CTA/kartu/link, reveal on scroll stagger, hero bertahap, micro-interaction FAQ + CTA WhatsApp sticky, header berbayang saat scroll; hanya transform/opacity 150-600ms, prefers-reduced-motion, konten terlihat tanpa JS), hook markup-nya (header sticky, data-hero, data-reveal per grup, details/summary, .cta-wa-sticky), rencana slot gambar anti-CLS berlabel + alt text semua img, gambar produk/logo client dari lampiran (termasuk hasil ekstrak PDF) yang dipakai menggantikan slot placeholder dengan label sumber, dan rencana og:image/twitter:image 1200x630 — bukan storyboard video. Caption & Paket Posting = paket SEO final: title tag, meta description, keyword lokal, slug/anchor, canonical, Open Graph + Twitter card LENGKAP termasuk og:image dan twitter:image wajib (placeholder terlabel domain contoh bila foto/domain asli belum ada, dicatat di checklist), dan rencana JSON-LD WAJIB LocalBusiness atau subtype sesuai niche (mis. AutoRental) + FAQPage (Service/Offer bila relevan, bukan pengganti) berisi data asli brief/dokumen client atau placeholder terlabel yang sama seperti konten — aggregateRating/review hanya dari data asli. Review CEO = cek model hibrida (fondasi BungRahman + arah gaya niche + sumber referensi tercatat) + cek GERBANG QC SEO poin per poin (tepat 1 H1, title, meta description, canonical, og:title/description/image, twitter:card + twitter:image, JSON-LD LocalBusiness/subtype, JSON-LD FAQPage, alt text semua img, viewport, struktur semantik/slot anti-CLS/checklist/CTA sticky — satu poin hilang = perlu revisi, bukan siap) + status placeholder (placeholder data bisnis masih ada = lolos bersyarat/perlu data, BUKAN siap publish, checklist sebelum publish menyebutnya satu per satu) + cek paket animasi wajib dan syaratnya (transform/opacity saja, 150-600ms, reduced-motion, tanpa JS konten terlihat, tidak merusak mobile/skeleton) + kesiapan produksi file HTML final.\n${LANDING_STANDARDS}`
          : "";
      const motionGuide = isMotionTask(task)
        ? motionStepGuide(step.stepIndex)
        : "";
      // Hybrid design model: the designer researches real design
      // references for the client's niche before setting the style
      // direction. Sources come from live web search and must be cited
      // verbatim in the step output; patterns only, never copied design.
      let designResearchBlock = "";
      if (task.format === "landing" && step.stepIndex === 2) {
        const nicheHint = task.brief.slice(0, 90);
        const queries = [
          `landing page design inspiration ${nicheHint}`,
          `website design color typography trends ${nicheHint}`,
        ];
        const found: string[] = [];
        for (const q of queries) {
          try {
            const res = await ctx.tool.web_search(q, { timeout_secs: 30 });
            for (const r of res.content.results.slice(0, 5)) {
              if (r.url) {
                found.push(
                  `- ${r.title} — ${r.url}${r.snippet ? `\n  ${r.snippet.slice(0, 240)}` : ""}`,
                );
              }
            }
          } catch {
            // Research failure is reported honestly in the prompt below.
          }
        }
        designResearchBlock =
          found.length > 0
            ? `\n\nHasil riset referensi desain internet untuk niche klien ini (sumber nyata dari pencarian web — catat nama + URL-nya persis di hasil kerjamu, ambil pola layout/warna/tipografinya saja, JANGAN menyalin desain/aset/brand mereka):\n${found.join("\n")}`
            : `\n\nCatatan riset: pencarian referensi desain internet untuk niche ini tidak mengembalikan hasil saat langkah ini dikerjakan. Tulis terus terang di hasil kerjamu bahwa riset referensi belum berhasil dan arah gaya sementara bertumpu pada design system khas BungRahman — jangan mengarang nama/URL referensi.`;
      }
      const memories = await loadMemoriesForPrompt(db, emp.id);
      const stepAttachments = await loadTaskAttachments(db, task.id);
      const stepAttachmentBlock = attachmentContextBlock(stepAttachments);
      const result = await ctx.inference.complete(
        `Brief konten: "${task.brief}"\nFormat terkunci: ${formatLabel}\nTujuan: ${task.goal}\nCTA: ${task.cta || "(ikuti pesan utama brief)"}\n\nLangkahmu sekarang: ${step.name}.\n${priorOutputs ? `\nHasil langkah sebelumnya (selesai otomatis antar karyawan — bangun di atasnya, jangan mengulang dari nol; pemilik menilai keseluruhan paket di review final):\n${priorOutputs}\n` : ""}\nKerjakan langkah ini sekarang dengan sungguh-sungguh dan spesifik terhadap brief di atas. Terapkan memori dan catatan belajarmu sendiri di bawah ini secara nyata: ulangi pola yang pernah disetujui pemilik, hindari kesalahan yang pernah dikoreksi, dan patuhi preferensi pemilik yang tercatat. Aturan keras: jangan mengarang angka, harga, testimoni, atau metrik yang tidak ada di brief dan dokumen client lampiran; kalau data belum tersedia, tulis terus terang bahwa data itu belum tersedia. Output akhir kantor ini adalah PRODUK JADI (file gambar/video/landing page final atau teks siap posting) sepaket judul, keyword, dan deskripsi — langkahmu adalah bahan produksinya, jadi buat hasilmu cukup final dan spesifik untuk langsung diproduksi. Jangan menahan produksi hanya karena platform/rasio tidak disebut di brief: pakai kanal utama kantor dan rasio vertikal 9:16 sebagai default, dan catat asumsi itu singkat saja. Untuk video, struktur wajib: hook 3 detik pertama, solusi/isi, lalu ajakan bertindak.${stepAttachmentBlock}${landingStepGuide}${motionGuide}${designResearchBlock}${memoryPromptBlock(emp.name, memories)}`,
        {
          system: `Kamu adalah karyawan AI di kantor virtual kreator konten. ${personaLine(emp)} Kamu sedang mengerjakan satu langkah produksi konten. ${isFinal ? "Ini langkah review final: hasilnya berhenti menunggu persetujuan pemilik." : "Langkahmu lanjut otomatis ke karyawan berikutnya setelah selesai — tidak berhenti menunggu approval pemilik; rantai hanya berhenti di review final."}`,
          schema: outputSchema,
          timeout_secs: 120,
          images: attachmentVisionImages(stepAttachments),
        },
      ).catch(async (e: unknown) => {
        await releaseClaim();
        throw e;
      });

      // If the owner held/cancelled the task while this step was being
      // generated, keep the output but do not advance the chain.
      const freshTask = (
        await db
          .select()
          .from(schema.tasks)
          .where(eq(schema.tasks.id, task.id))
          .limit(1)
      )[0];
      const chainStillRunning =
        freshTask?.status === "berjalan" &&
        freshTask.currentStep === task.currentStep;

      if (isFinal || !chainStillRunning) {
        // Final review is the ONE owner-approval stop in the chain.
        await db
          .update(schema.taskSteps)
          .set({
            status: "menunggu_review",
            output: result.hasil,
            updatedAt: new Date(),
          })
          .where(eq(schema.taskSteps.id, step.id));
      } else {
        // Intermediate step: complete it and hand over to the next
        // employee automatically — no owner approval in between, and no
        // owner-verdict memory (the owner has not approved anything yet).
        await db
          .update(schema.taskSteps)
          .set({
            status: "selesai",
            output: result.hasil,
            updatedAt: new Date(),
          })
          .where(eq(schema.taskSteps.id, step.id));
        await setEmployeeStatus(db, emp.id, "idle", null);
        await db
          .update(schema.tasks)
          .set({ currentStep: task.currentStep + 1, updatedAt: new Date() })
          .where(eq(schema.tasks.id, task.id));
        if (nextStep) {
          await db
            .update(schema.taskSteps)
            .set({ status: "proses", updatedAt: new Date() })
            .where(eq(schema.taskSteps.id, nextStep.id));
          if (nextStep.employeeId) {
            await setEmployeeStatus(
              db,
              nextStep.employeeId,
              "working",
              task.id,
            );
          }
        }
      }
      await addMessage(db, {
        sender: "employee",
        employeeId: emp.id,
        taskId: task.id,
        text: result.laporan,
      });
      if (!isFinal && chainStillRunning && nextStep) {
        const nextEmp = nextStep.employeeId
          ? (
              await db
                .select()
                .from(schema.employees)
                .where(eq(schema.employees.id, nextStep.employeeId))
                .limit(1)
            )[0]
          : undefined;
        const ceo = await employeeByPreset(db, "ceo");
        await addMessage(db, {
          sender: "employee",
          employeeId: ceo?.id ?? null,
          taskId: task.id,
          text: `Langkah "${step.name}" beres, lanjut otomatis ke ${nextEmp?.name ?? "tim"} untuk "${nextStep.name}" — tanpa menunggu approval, berhenti di review final aja.`,
        });
      }
      // Work log only — a lesson is distilled later, from the owner's
      // final verdict, never from this automatic hand-over.
      await addMemory(db, {
        employeeId: emp.id,
        category: "log_kerja",
        text: isFinal
          ? `Menyelesaikan langkah final "${step.name}" untuk tugas "${task.title}" dan menyerahkannya untuk review final pemilik: ${excerpt(result.laporan, 180)}`
          : `Menyelesaikan langkah "${step.name}" untuk tugas "${task.title}", lanjut otomatis ke langkah berikutnya antar karyawan: ${excerpt(result.laporan, 180)}`,
        source: "worklog",
        taskId: task.id,
        stepId: step.id,
        dedupeKey: `worklog:step:${step.id}:${hashText(result.hasil)}`,
      });
      await releaseClaim();
      ctx.invalidateQueries();
      return {
        ok: true,
        stepName: step.name,
        employeeName: emp.name,
        isFinalReview: isFinal,
        nextStepName: isFinal ? null : (nextStep?.name ?? null),
      };
    },
  }),

  approveStep: defineAction({
    description:
      "Owner taps OK Lanjut at the final review (the chain's only owner-approval stop): approves the finished package and produces the finished product bundle (product file + judul + keyword + deskripsi) alongside the .txt content package. Intermediate steps normally advance automatically via submitStep and never wait for this.",
    request: z.object({ taskId: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.tasks)
        .where(eq(schema.tasks.id, args.taskId))
        .limit(1);
      const task = rows[0];
      if (!task) throw new Error("Tugas tidak ditemukan.");
      const steps = await db
        .select()
        .from(schema.taskSteps)
        .where(eq(schema.taskSteps.taskId, task.id))
        .orderBy(asc(schema.taskSteps.stepIndex));
      const step = steps[task.currentStep];
      if (!step || step.status !== "menunggu_review") {
        throw new Error("Tidak ada hasil yang menunggu persetujuan.");
      }
      await db
        .update(schema.taskSteps)
        .set({ status: "selesai", updatedAt: new Date() })
        .where(eq(schema.taskSteps.id, step.id));
      if (step.employeeId) {
        await setEmployeeStatus(db, step.employeeId, "idle", null);
        // Owner verdict teaches: distill the approved pattern into the
        // step owner's own memory, exactly once per step+verdict.
        await addMemory(db, {
          employeeId: step.employeeId,
          category: "pola_disetujui",
          text: `Pola disetujui pemilik pada langkah "${step.name}" tugas "${task.title}": ${excerpt(step.output ?? "", 280)}`,
          source: "approved",
          taskId: task.id,
          stepId: step.id,
          dedupeKey: `verdict:approved:step:${step.id}`,
        });
      }

      const isLast = task.currentStep >= steps.length - 1;
      if (isLast) {
        const doneSteps = steps.map((s) =>
          s.id === step.id ? { ...s, status: "selesai" as const } : s,
        );
        const pkg = {
          judul: task.title,
          brief: task.brief,
          format: task.format,
          modelVideo: task.videoModel,
          tujuan: task.goal,
          cta: task.cta,
          dibuatPada: new Date().toISOString(),
          bagian: doneSteps.map((s) => ({
            langkah: s.name,
            hasil: s.output ?? "",
          })),
          qc: isMotionTask(task)
            ? [
                `/motion tersinkron skill ${MOTION_SKILL_VERSION}: intake kode 1-10 + Gate 1-4 + caption selesai otomatis antar karyawan berurutan, paket final disetujui pemilik di review akhir, spec terkunci tidak berubah diam-diam`,
                ...MOTION_QC_CHECKLIST.map(
                  (c, i) => `Gate 5 QC ${i + 1}: ${c}`,
                ),
                "Send destination: pilihan kirim final menyebut tujuan — Kirim ke Paham60Detik / Kirim ke Roblox / Jangan kirim. Produk jadi + paket ini BELUM dikirim/diposting; pemilik yang memilih dan memutuskan.",
              ]
            : [
                "Asset Gate: semua aset & klaim bersumber dari brief pemilik",
                "Isaac Check: format, hook 3 detik, dan CTA sudah diperiksa per langkah",
                "Send Check: produk jadi + paket ini BELUM diposting — posting hanya oleh pemilik setelah persetujuan final",
              ],
        };
        await db
          .update(schema.tasks)
          .set({
            status: "selesai",
            packageJson: JSON.stringify(pkg, null, 2),
            updatedAt: new Date(),
          })
          .where(eq(schema.tasks.id, task.id));
        // Owner's rule: output kantor = produk jadi. The final approval
        // immediately produces the finished product bundle (product file +
        // judul + keyword + deskripsi), alongside the .txt package above.
        const product = await produceProduct(ctx, db, task.id);
        const ceo = await employeeByPreset(db, "ceo");
        const productLine =
          product.status === "siap"
            ? `Produk jadinya sudah diproduksi sepaket judul, keyword, dan deskripsi siap pakai — lihat dan unduh di kartu tugas, file .txt paketnya juga tetap ada.`
            : product.status === "proses"
              ? `${task.format === "landing" ? "File HTML landing page-nya" : task.format === "gambar" ? "Gambar finalnya" : "Video finalnya"} sedang diproduksi tim sekarang${task.format === "gambar" ? " dan wajib lolos gerbang QC visual (checklist dari catatan revisi pemilik) sebelum statusnya siap" : isMotionTask(task) ? ` mengikuti skill /motion ${MOTION_SKILL_VERSION} dan wajib lolos QC Gate 5 sebelum statusnya siap` : ""}; judul, keyword, dan deskripsinya sudah siap di kartu tugas, file finalnya menyusul di tempat yang sama begitu jadi. File .txt paketnya juga tetap ada.`
              : `Tapi produksi produk jadinya gagal (${product.error ?? "alasan tidak diketahui"}). File .txt paketnya tetap ada di kartu tugas — ketuk "Coba Produksi Lagi" di sana untuk mengulang produksinya.`;
        await addMessage(db, {
          sender: "employee",
          employeeId: ceo?.id ?? null,
          taskId: task.id,
          text: `Review akhir beres: "${task.title}" lolos semua langkah. ${productLine} Ingat, belum ada yang diposting — posting tetap keputusanmu.`,
        });
      } else {
        const next = steps[task.currentStep + 1];
        await db
          .update(schema.tasks)
          .set({
            currentStep: task.currentStep + 1,
            updatedAt: new Date(),
          })
          .where(eq(schema.tasks.id, task.id));
        if (next) {
          await db
            .update(schema.taskSteps)
            .set({ status: "proses", updatedAt: new Date() })
            .where(eq(schema.taskSteps.id, next.id));
          if (next.employeeId) {
            await setEmployeeStatus(db, next.employeeId, "working", task.id);
            const nextEmp = (
              await db
                .select()
                .from(schema.employees)
                .where(eq(schema.employees.id, next.employeeId))
                .limit(1)
            )[0];
            const ceo = await employeeByPreset(db, "ceo");
            await addMessage(db, {
              sender: "employee",
              employeeId: ceo?.id ?? null,
              taskId: task.id,
              text: `Langkah "${step.name}" kamu setujui. Gue delegasikan lanjut ke ${nextEmp?.name ?? "tim"} untuk "${next.name}".`,
            });
          }
        }
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  produceProduct: defineAction({
    description:
      "Produces (or re-produces with force) the finished product bundle for a completed task: product file + judul + keyword + deskripsi siap pakai, alongside the .txt package. For gambar tasks the optional revisionNote (owner revision note) is stored on the task and passed verbatim into the image prompt at the highest priority, together with the newest catatan_owner/kesalahan_dihindari memories of the visual employees; the image must be photorealistic like a real camera photo (never animation/cartoon/illustration/isometric 3D render/clip-art/flat vector or a deterministic code-drawn composite; the navy-yellow poster text layout stays as an overlay around the photo) and must pass the visual QC checklist gate — including its photorealism point — before its status becomes siap, otherwise it is marked perlu_revisi with the failed points. For /motion video tasks (synced skill d03ab09: intake kode 1-10, Gate 1-5, realistic assets, per-item illustration below the checklist box, animation principles, motion offset, frontal zoom) production renders per the approved Gate 4 spec and the video must pass the Gate 5 Final QC checklist before its status becomes siap, otherwise perlu_revisi with the failed Gate 5 points. For landing page tasks the HTML must pass the server-side SEO QC gate (1 H1, title/meta/canonical, og:image + twitter:image, JSON-LD LocalBusiness/subtype + FAQPage, alt text, viewport) before siap; missing points mark it perlu_revisi, and business-data placeholders still present mark it lolos_bersyarat (needs real data, not publish-ready). Client reference documents uploaded to the task (compro PDF/images) are the source of truth for business data and product visuals in every format.",
    request: z.object({
      taskId: z.number().int().positive(),
      force: z.boolean().default(false),
      revisionNote: z.string().max(4000).optional(),
    }),
    response: z.object({ ok: z.literal(true), productStatus: z.string() }),
    async handler(ctx, args): Promise<{ ok: true; productStatus: string }> {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.tasks)
        .where(eq(schema.tasks.id, args.taskId))
        .limit(1);
      const task = rows[0];
      if (!task) throw new Error("Tugas tidak ditemukan.");
      if (task.status !== "selesai") {
        throw new Error(
          "Produk jadi baru diproduksi setelah review final disetujui pemilik.",
        );
      }
      if (task.productStatus === "proses" && !args.force) {
        throw new Error("Produk jadi tugas ini sedang diproduksi.");
      }
      if (task.productStatus === "siap" && !args.force) {
        throw new Error("Produk jadi tugas ini sudah siap di kartu tugas.");
      }
      const product = await produceProduct(ctx, db, task.id, {
        revisionNote: args.revisionNote,
      });
      ctx.invalidateQueries();
      if (product.status === "gagal") {
        throw new Error(
          `Produksi produk jadi gagal: ${product.error ?? "alasan tidak diketahui"}`,
        );
      }
      return { ok: true, productStatus: product.status };
    },
  }),

  saveProductImage: defineAction({
    description:
      "Saves the finished image produced by the background production agent as the task's product (pass the file as {\"$file\": \"<path>\"} for imageBase64), together with its visual QC checklist report (including the photorealism point: reads as a real camera photo, not animation/illustration); the server grants status siap only when every checklist point passes, otherwise the product is marked perlu_revisi with the failed points.",
    request: z.object({
      taskId: z.number().int().positive(),
      runId: z.string().max(120).optional(),
      imageBase64: z.string().min(100),
      contentType: z.string().max(80).default("image/png"),
      qcAttempts: z.number().int().min(1).max(3).default(1),
      qcItems: z
        .array(
          z.object({
            label: z.string().min(1).max(2000),
            pass: z.boolean(),
            note: z.string().max(1000).default(""),
          }),
        )
        .min(1)
        .max(20),
      qcFailed: z.array(z.string().max(2000)).max(20).default([]),
    }),
    response: z.object({
      ok: z.literal(true),
      productStatus: z.string(),
      qcFailed: z.array(z.string()),
    }),
    async handler(
      ctx,
      args,
    ): Promise<{ ok: true; productStatus: string; qcFailed: string[] }> {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.tasks)
        .where(eq(schema.tasks.id, args.taskId))
        .limit(1);
      const task = rows[0];
      if (!task) throw new Error("Tugas tidak ditemukan.");
      if (task.format !== "gambar") {
        throw new Error("Tugas ini bukan format gambar.");
      }
      const currentQc = parseProductQc(task.productQcJson);
      if (
        args.runId &&
        currentQc?.runId &&
        args.runId !== currentQc.runId
      ) {
        throw new Error(
          "Hasil produksi gambar ini dari putaran lama yang sudah digantikan putaran baru; abaikan.",
        );
      }
      if (!args.contentType.startsWith("image/")) {
        throw new Error("File produk gambar harus berupa gambar.");
      }
      const base64 = args.imageBase64.replace(/^data:[^;]+;base64,/, "");
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      if (bytes.length < 1000) {
        throw new Error("File gambar yang diterima terlalu kecil / tidak valid.");
      }
      const ext = args.contentType.includes("webp")
        ? "webp"
        : args.contentType.includes("jpeg") ||
            args.contentType.includes("jpg")
          ? "jpg"
          : "png";
      const key = `produk/tugas-${task.id}-gambar-${Date.now()}.${ext}`;
      await ctx.blobs.put(key, bytes, { contentType: args.contentType });
      const oldBlobKey = task.productBlobKey;
      // QC gate, enforced server-side: "siap" only when the report covers
      // the whole stored checklist and every point passes.
      const checklist = currentQc?.checklist ?? args.qcItems.map((i) => i.label);
      const failedFromItems = args.qcItems
        .filter((i) => !i.pass)
        .map((i) => i.label);
      const failed = [...new Set([...failedFromItems, ...args.qcFailed])];
      const coversChecklist = args.qcItems.length >= checklist.length;
      const passed = coversChecklist && failed.length === 0;
      const productStatus = passed ? "siap" : "perlu_revisi";
      await db
        .update(schema.tasks)
        .set({
          productStatus,
          productKind: "gambar",
          productBlobKey: key,
          productContentType: args.contentType,
          productError: passed
            ? null
            : `QC visual belum lolos (${args.qcAttempts} percobaan): ${failed.join(" | ") || "laporan QC tidak mencakup seluruh checklist"}`,
          productAt: new Date(),
          productQcJson: JSON.stringify({
            status: passed ? "lolos" : "perlu_revisi",
            runId: args.runId ?? currentQc?.runId,
            attempts: args.qcAttempts,
            checkedAt: new Date().toISOString(),
            checklist,
            items: args.qcItems,
            failed,
          } satisfies ProductQc),
          updatedAt: new Date(),
        })
        .where(eq(schema.tasks.id, task.id));
      if (oldBlobKey && oldBlobKey !== key) {
        await ctx.blobs.delete(oldBlobKey).catch(() => undefined);
      }
      const ceo = await employeeByPreset(db, "ceo");
      await addMessage(db, {
        sender: "employee",
        employeeId: ceo?.id ?? null,
        taskId: task.id,
        text: passed
          ? `Gambar final "${task.title}" sudah diproduksi dan LOLOS gerbang QC visual (${checklist.length}/${checklist.length} poin checklist, ${args.qcAttempts} percobaan). Gambarnya ada di kartu tugas sepaket judul, keyword, deskripsi, dan file .txt paketnya. Belum diposting — posting tetap keputusanmu.`
          : `Gambar "${task.title}" sudah diproduksi ${args.qcAttempts} percobaan tapi QC visualnya BELUM lolos, jadi statusnya perlu revisi (bukan siap). Poin yang gagal: ${failed.join(" | ") || "laporan QC tidak mencakup seluruh checklist"}. Gambar terbaiknya tetap bisa dilihat di kartu tugas; tulis catatan revisi di kolomnya lalu produksi ulang. Belum diposting.`,
      });
      ctx.invalidateQueries();
      return { ok: true, productStatus, qcFailed: failed };
    },
  }),

  saveProductVideo: defineAction({
    description:
      "Saves the finished video file produced by the background production agent as the task's product (pass the file as {\"$file\": \"<path>\"} for videoBase64). For /motion tasks (synced skill d03ab09) the agent must also pass its Gate 5 Final QC report (runId, qcAttempts, qcItems for every checklist point, qcFailed); the server grants status siap only when the report covers the whole Gate 5 checklist and every point passes, otherwise the product is marked perlu_revisi with the failed points.",
    request: z.object({
      taskId: z.number().int().positive(),
      runId: z.string().max(120).optional(),
      videoBase64: z.string().min(100),
      contentType: z.string().max(80).default("video/mp4"),
      qcAttempts: z.number().int().min(1).max(3).default(1),
      qcItems: z
        .array(
          z.object({
            label: z.string().min(1).max(2000),
            pass: z.boolean(),
            note: z.string().max(1000).default(""),
          }),
        )
        .max(20)
        .default([]),
      qcFailed: z.array(z.string().max(2000)).max(20).default([]),
    }),
    response: z.object({
      ok: z.literal(true),
      productStatus: z.string(),
      qcFailed: z.array(z.string()),
    }),
    async handler(
      ctx,
      args,
    ): Promise<{ ok: true; productStatus: string; qcFailed: string[] }> {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.tasks)
        .where(eq(schema.tasks.id, args.taskId))
        .limit(1);
      const task = rows[0];
      if (!task) throw new Error("Tugas tidak ditemukan.");
      if (task.format !== "video") {
        throw new Error("Tugas ini bukan format video.");
      }
      const motion = isMotionTask(task);
      const currentQc = parseProductQc(task.productQcJson);
      if (
        motion &&
        args.runId &&
        currentQc?.runId &&
        args.runId !== currentQc.runId
      ) {
        throw new Error(
          "Hasil produksi /motion ini dari putaran lama yang sudah digantikan putaran baru; abaikan.",
        );
      }
      const base64 = args.videoBase64.replace(/^data:[^;]+;base64,/, "");
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      if (bytes.length < 1000) {
        throw new Error("File video yang diterima terlalu kecil / tidak valid.");
      }
      const ext = args.contentType.includes("webm") ? "webm" : "mp4";
      const key = `produk/tugas-${task.id}-video-${Date.now()}.${ext}`;
      await ctx.blobs.put(key, bytes, { contentType: args.contentType });
      const oldBlobKey = task.productBlobKey;
      // Gate 5 QC gate for /motion, enforced server-side like the image
      // QC gate: "siap" only when the report covers the whole stored
      // Gate 5 checklist and every point passes. A /motion save without
      // a QC report can never become "siap". Other video models keep
      // their existing behaviour (file saved = siap).
      const checklist = motion
        ? (currentQc?.checklist ?? MOTION_QC_CHECKLIST)
        : [];
      const failedFromItems = args.qcItems
        .filter((i) => !i.pass)
        .map((i) => i.label);
      const failed = motion
        ? [...new Set([...failedFromItems, ...args.qcFailed])]
        : [];
      const reportedLabels = new Set(args.qcItems.map((i) => i.label));
      const coversChecklist =
        !motion || checklist.every((label) => reportedLabels.has(label));
      const passed = coversChecklist && failed.length === 0;
      const productStatus = passed ? "siap" : "perlu_revisi";
      await db
        .update(schema.tasks)
        .set({
          productStatus,
          productKind: "video",
          productBlobKey: key,
          productContentType: args.contentType,
          productError: passed
            ? null
            : `Gate 5 QC /motion belum lolos (${args.qcAttempts} percobaan): ${failed.join(" | ") || "laporan QC tidak mencakup seluruh checklist Gate 5"}`,
          productAt: new Date(),
          ...(motion
            ? {
                productQcJson: JSON.stringify({
                  status: passed ? "lolos" : "perlu_revisi",
                  runId: args.runId ?? currentQc?.runId,
                  attempts: args.qcAttempts,
                  checkedAt: new Date().toISOString(),
                  checklist,
                  items: args.qcItems,
                  failed,
                } satisfies ProductQc),
              }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(schema.tasks.id, task.id));
      if (oldBlobKey && oldBlobKey !== key) {
        await ctx.blobs.delete(oldBlobKey).catch(() => undefined);
      }
      const ceo = await employeeByPreset(db, "ceo");
      await addMessage(db, {
        sender: "employee",
        employeeId: ceo?.id ?? null,
        taskId: task.id,
        text: !motion
          ? `Video final "${task.title}" sudah jadi dan tersimpan di kartu tugas, sepaket judul, keyword, deskripsi, dan file .txt paketnya. Belum diposting — posting tetap keputusanmu.`
          : passed
            ? `Video /motion "${task.title}" sudah jadi dan LOLOS Gate 5 Final QC (${checklist.length}/${checklist.length} poin checklist, ${args.qcAttempts} percobaan). Videonya ada di kartu tugas sepaket judul, keyword, deskripsi, dan file .txt paketnya. Belum dikirim/diposting — pilihanmu: Kirim ke Paham60Detik, Kirim ke Roblox, atau Jangan kirim.`
            : `Video /motion "${task.title}" sudah diproduksi ${args.qcAttempts} percobaan tapi Gate 5 QC-nya BELUM lolos, jadi statusnya perlu revisi (bukan siap). Poin yang gagal: ${failed.join(" | ") || "laporan QC tidak mencakup seluruh checklist Gate 5"}. Video terbaiknya tetap bisa dilihat di kartu tugas; produksi ulang setelah revisi. Belum dikirim/diposting.`,
      });
      ctx.invalidateQueries();
      return { ok: true, productStatus, qcFailed: failed };
    },
  }),

  saveProductLanding: defineAction({
    description:
      "Saves the finished landing page HTML file produced by the background production agent as the task's product (pass the file as {\"$file\": \"<path>\"} for htmlBase64) and runs the server-side SEO QC gate before granting any ready status: exactly 1 H1, title, meta description, canonical, og:title/description/image, twitter:card + twitter:image, JSON-LD LocalBusiness (or niche subtype) + FAQPage, alt text on every img, viewport, plus the office structure standards. A missing point marks the product perlu_revisi with the failed points named; passing with business-data placeholders still present ([KOTA], [NAMA ...], placeholder domain/og:image, placeholder image slots) marks it lolos_bersyarat (needs real data, not publish-ready); only a clean pass is siap. The mandatory animation package is injected server-side.",
    request: z.object({
      taskId: z.number().int().positive(),
      htmlBase64: z.string().min(100),
    }),
    response: z.object({
      ok: z.literal(true),
      productStatus: z.string(),
      qcFailed: z.array(z.string()),
      placeholders: z.array(z.string()),
    }),
    async handler(
      ctx,
      args,
    ): Promise<{
      ok: true;
      productStatus: string;
      qcFailed: string[];
      placeholders: string[];
    }> {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.tasks)
        .where(eq(schema.tasks.id, args.taskId))
        .limit(1);
      const task = rows[0];
      if (!task) throw new Error("Tugas tidak ditemukan.");
      if (task.format !== "landing") {
        throw new Error("Tugas ini bukan format landing page.");
      }
      const raw = args.htmlBase64.trim();
      const decoded = /^<!doctype html>/i.test(raw)
        ? raw
        : new TextDecoder().decode(
            Uint8Array.from(atob(raw.replace(/^data:[^;]+;base64,/, "")), (c) =>
              c.charCodeAt(0),
            ),
          );
      // SEO QC gate on the file as produced (before safeguard injection).
      const audit = auditLandingHtml(decoded);
      const productStatus =
        audit.failed.length > 0
          ? "perlu_revisi"
          : audit.placeholders.length > 0
            ? "lolos_bersyarat"
            : "siap";
      const previousQc = parseProductQc(task.productQcJson);
      const attempts = (previousQc?.attempts ?? 0) + 1;
      const html = finalizeLandingHtml(decoded);
      const key = `produk/tugas-${task.id}-landing-${Date.now()}.html`;
      await ctx.blobs.put(key, html, { contentType: "text/html" });
      const oldBlobKey = task.productBlobKey;
      await db
        .update(schema.tasks)
        .set({
          productStatus,
          productKind: "landing",
          productBlobKey: key,
          productContentType: "text/html",
          productError:
            audit.failed.length > 0
              ? `Gerbang QC SEO belum lolos. Poin yang kurang: ${audit.failed.join("; ")}.`
              : null,
          productQcJson: JSON.stringify({
            status: productStatus === "siap" ? "lolos" : productStatus,
            attempts,
            checkedAt: new Date().toISOString(),
            checklist: LANDING_SEO_QC_CHECKLIST,
            items: audit.items,
            failed: audit.failed,
            placeholders: audit.placeholders,
          } satisfies ProductQc),
          productAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(schema.tasks.id, task.id));
      if (oldBlobKey && oldBlobKey !== key) {
        await ctx.blobs.delete(oldBlobKey).catch(() => undefined);
      }
      const ceo = await employeeByPreset(db, "ceo");
      await addMessage(db, {
        sender: "employee",
        employeeId: ceo?.id ?? null,
        taskId: task.id,
        text:
          productStatus === "perlu_revisi"
            ? `Landing page "${task.title}" sudah diproduksi tapi BELUM lolos gerbang QC SEO kantor, jadi statusnya perlu revisi (bukan siap). Poin yang kurang: ${audit.failed.join("; ")}. File-nya tetap bisa dilihat/diunduh di kartu tugas; produksi ulang setelah poin itu dilengkapi. Belum dipublish ke mana pun.`
            : productStatus === "lolos_bersyarat"
              ? `Landing page "${task.title}" LOLOS gerbang QC SEO kantor (${LANDING_SEO_QC_CHECKLIST.length}/${LANDING_SEO_QC_CHECKLIST.length} poin: H1 tunggal, title/meta/canonical, og:image + twitter:image, JSON-LD LocalBusiness + FAQPage, alt text, viewport), tapi statusnya LOLOS BERSYARAT / perlu data — BELUM siap publish karena placeholder ini masih harus diganti data asli: ${audit.placeholders.join("; ")}. File HTML-nya ada di kartu tugas sepaket judul/title tag, keyword, meta description, dan file .txt paketnya; cek juga checklist sebelum publish di dalam file. Belum dipublish ke mana pun; itu keputusanmu.`
              : `Landing page final "${task.title}" sudah jadi dan LOLOS gerbang QC SEO kantor (${LANDING_SEO_QC_CHECKLIST.length}/${LANDING_SEO_QC_CHECKLIST.length} poin) tanpa placeholder data bisnis: satu file HTML siap pakai di kartu tugas (ada pratinjaunya), sepaket judul/title tag, keyword, meta description, dan file .txt paketnya. Tetap cek checklist sebelum publish di dalam file. Belum dipublish ke mana pun; itu keputusanmu.`,
      });
      ctx.invalidateQueries();
      return {
        ok: true,
        productStatus,
        qcFailed: audit.failed,
        placeholders: audit.placeholders,
      };
    },
  }),

  addTaskAttachment: defineAction({
    description:
      "Uploads a client reference document (JPG/PNG/WebP image or PDF company profile, max 10 MB, max 12 files per task) onto a task so employees and production can use it as the source of truth for business data and product/service visuals. PDFs are text-extracted and their embedded images extracted (max 8 from the first 15 pages) into image attachments; the response reports what was extracted and any honest limits (e.g. scanned PDF without a text layer).",
    request: z.object({
      taskId: z.number().int().positive(),
      fileName: z.string().trim().min(1).max(200),
      contentType: z.enum([
        "image/jpeg",
        "image/png",
        "image/webp",
        "application/pdf",
      ]),
      dataBase64: z.string().min(100).max(14_500_000),
      // Downscaled JPEG/PNG working copy for images (vision context +
      // embedding into the finished product); original stays in blobs.
      workingDataBase64: z.string().max(ATTACHMENT_WORKING_MAX_BASE64).optional(),
      workingContentType: z.enum(["image/jpeg", "image/png"]).optional(),
    }),
    response: z.object({
      ok: z.literal(true),
      attachmentId: z.number(),
      kind: z.string(),
      extractedChars: z.number(),
      extractedImages: z.number(),
      pageCount: z.number().nullable(),
      note: z.string(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const taskRows = await db
        .select()
        .from(schema.tasks)
        .where(eq(schema.tasks.id, args.taskId))
        .limit(1);
      const task = taskRows[0];
      if (!task) throw new Error("Tugas tidak ditemukan.");
      if (!ATTACHMENT_CONTENT_TYPES.has(args.contentType)) {
        throw new Error(
          "Tipe file tidak didukung. Unggah gambar JPG/PNG/WebP atau PDF company profile.",
        );
      }
      const existing = await loadTaskAttachments(db, task.id);
      const uploadedCount = existing.filter(
        (a) => a.kind !== "gambar_pdf",
      ).length;
      if (uploadedCount >= ATTACHMENT_MAX_FILES) {
        throw new Error(
          `Sudah ada ${ATTACHMENT_MAX_FILES} dokumen di tugas ini (batas maksimum). Hapus yang tidak dipakai dulu.`,
        );
      }
      const cleanBase64 = args.dataBase64.replace(/^data:[^;]+;base64,/, "");
      let bytes: Uint8Array;
      try {
        bytes = Uint8Array.from(atob(cleanBase64), (c) => c.charCodeAt(0));
      } catch {
        throw new Error("File tidak terbaca (base64 rusak). Coba unggah ulang.");
      }
      if (bytes.length > ATTACHMENT_MAX_BYTES) {
        throw new Error(
          `File terlalu besar (${(bytes.length / 1024 / 1024).toFixed(1)} MB). Maksimal 10 MB per file — kompres PDF/gambarnya dulu.`,
        );
      }
      if (bytes.length === 0) {
        throw new Error("File kosong. Pilih file lain.");
      }
      const isPdf = args.contentType === "application/pdf";
      const ext = isPdf
        ? "pdf"
        : args.contentType === "image/png"
          ? "png"
          : args.contentType === "image/webp"
            ? "webp"
            : "jpg";
      const blobKey = `lampiran/tugas-${task.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      await ctx.blobs.put(blobKey, bytes, { contentType: args.contentType });
      const inserted = await db
        .insert(schema.taskAttachments)
        .values({
          taskId: task.id,
          fileName: args.fileName,
          contentType: args.contentType,
          sizeBytes: bytes.length,
          blobKey,
          kind: isPdf ? "pdf" : "gambar",
          workingDataBase64: isPdf ? null : (args.workingDataBase64 ?? null),
          workingContentType: isPdf
            ? null
            : (args.workingContentType ?? null),
        })
        .returning({ id: schema.taskAttachments.id });
      const attachmentId = inserted[0]?.id ?? 0;
      let extractedChars = 0;
      let extractedImages = 0;
      let pageCount: number | null = null;
      let note = "";
      if (isPdf) {
        const row = (
          await db
            .select()
            .from(schema.taskAttachments)
            .where(eq(schema.taskAttachments.id, attachmentId))
            .limit(1)
        )[0];
        if (row) {
          const result = await extractPdfAttachment(ctx, db, task.id, row, bytes);
          extractedChars = result.extractedText?.length ?? 0;
          extractedImages = result.imagesCreated;
          pageCount = result.pageCount;
          note = result.note;
          await db
            .update(schema.taskAttachments)
            .set({
              extractedText: result.extractedText,
              pageCount: result.pageCount,
            })
            .where(eq(schema.taskAttachments.id, attachmentId));
        }
      }
      ctx.invalidateQueries();
      return {
        ok: true as const,
        attachmentId,
        kind: isPdf ? "pdf" : "gambar",
        extractedChars,
        extractedImages,
        pageCount,
        note,
      };
    },
  }),

  deleteTaskAttachment: defineAction({
    description:
      "Deletes one client reference document (and, for a PDF, the images extracted from it) from a task, including its stored file.",
    request: z.object({ attachmentId: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.taskAttachments)
        .where(eq(schema.taskAttachments.id, args.attachmentId))
        .limit(1);
      const row = rows[0];
      if (!row) throw new Error("Dokumen tidak ditemukan.");
      const derived = await db
        .select()
        .from(schema.taskAttachments)
        .where(eq(schema.taskAttachments.sourceAttachmentId, row.id));
      for (const item of [row, ...derived]) {
        if (item.blobKey) {
          await ctx.blobs.delete(item.blobKey).catch(() => undefined);
        }
        await db
          .delete(schema.taskAttachments)
          .where(eq(schema.taskAttachments.id, item.id));
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  getTaskAttachmentContent: defineAction({
    description:
      "Returns the readable content of one client reference document for the production agent: for images the size-capped working copy as base64 (embed it into the finished product, e.g. as a data URI replacing a placeholder slot, labelled as the client's asset); for PDFs the extracted text plus the ids of images extracted from it. The original file stays in blobs for preview/download.",
    request: z.object({ attachmentId: z.number().int().positive() }),
    response: z.object({
      attachmentId: z.number(),
      taskId: z.number(),
      fileName: z.string(),
      kind: z.string(),
      contentType: z.string(),
      dataBase64: z.string().nullable(),
      extractedText: z.string().nullable(),
      extractedImageIds: z.array(z.number()),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.taskAttachments)
        .where(eq(schema.taskAttachments.id, args.attachmentId))
        .limit(1);
      const row = rows[0];
      if (!row) throw new Error("Dokumen tidak ditemukan.");
      const derived = await db
        .select()
        .from(schema.taskAttachments)
        .where(eq(schema.taskAttachments.sourceAttachmentId, row.id))
        .orderBy(asc(schema.taskAttachments.id));
      return {
        attachmentId: row.id,
        taskId: row.taskId,
        fileName: row.fileName,
        kind: row.kind,
        contentType: row.workingContentType ?? row.contentType,
        dataBase64: row.workingDataBase64,
        extractedText: row.extractedText,
        extractedImageIds: derived.map((d) => d.id),
      };
    },
  }),

  reportProductFailure: defineAction({
    description:
      "Reports that background product production (gambar/video/landing page) failed, so the task card shows the failure and the owner can retry production.",
    request: z.object({
      taskId: z.number().int().positive(),
      runId: z.string().max(120).optional(),
      error: z.string().trim().min(1).max(1000),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.tasks)
        .where(eq(schema.tasks.id, args.taskId))
        .limit(1);
      const task = rows[0];
      if (!task) throw new Error("Tugas tidak ditemukan.");
      const currentQc = parseProductQc(task.productQcJson);
      const staleRun =
        !!args.runId && !!currentQc?.runId && args.runId !== currentQc.runId;
      if (task.productStatus === "proses" && !staleRun) {
        await db
          .update(schema.tasks)
          .set({
            productStatus: "gagal",
            productError: args.error,
            updatedAt: new Date(),
          })
          .where(eq(schema.tasks.id, task.id));
        const ceo = await employeeByPreset(db, "ceo");
        await addMessage(db, {
          sender: "employee",
          employeeId: ceo?.id ?? null,
          taskId: task.id,
          text: `Produksi produk jadi "${task.title}" gagal: ${args.error} Judul, keyword, deskripsi, dan file .txt paketnya tetap ada di kartu tugas — ketuk "Coba Produksi Lagi" untuk mengulang.`,
        });
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  reviseStep: defineAction({
    description:
      "Owner requests a revision at the final review with a note; the final step goes back to in-progress and stops at the final review again when redone.",
    request: z.object({
      taskId: z.number().int().positive(),
      note: z.string().trim().min(1).max(500),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.tasks)
        .where(eq(schema.tasks.id, args.taskId))
        .limit(1);
      const task = rows[0];
      if (!task) throw new Error("Tugas tidak ditemukan.");
      const steps = await db
        .select()
        .from(schema.taskSteps)
        .where(eq(schema.taskSteps.taskId, task.id))
        .orderBy(asc(schema.taskSteps.stepIndex));
      const step = steps[task.currentStep];
      if (!step || step.status !== "menunggu_review") {
        throw new Error("Tidak ada hasil yang bisa direvisi.");
      }
      await db
        .update(schema.taskSteps)
        .set({
          status: "proses",
          output: `[Catatan revisi pemilik: ${args.note}]\n\n${step.output ?? ""}`,
          updatedAt: new Date(),
        })
        .where(eq(schema.taskSteps.id, step.id));
      if (step.employeeId) {
        await setEmployeeStatus(db, step.employeeId, "working", task.id);
        // The owner's revision note becomes this employee's lesson,
        // verbatim-grounded, exactly once per step+note.
        await addMemory(db, {
          employeeId: step.employeeId,
          category: "kesalahan_dihindari",
          text: `Koreksi pemilik pada langkah "${step.name}" tugas "${task.title}": "${args.note}" — terapkan koreksi ini dan jangan ulangi hal yang dikoreksi pada pekerjaan berikutnya.`,
          source: "revision",
          taskId: task.id,
          stepId: step.id,
          dedupeKey: `verdict:revision:step:${step.id}:${hashText(args.note)}`,
        });
        const emp = (
          await db
            .select()
            .from(schema.employees)
            .where(eq(schema.employees.id, step.employeeId))
            .limit(1)
        )[0];
        await addMessage(db, {
          sender: "employee",
          employeeId: emp?.id ?? null,
          taskId: task.id,
          text: `Siap, revisi "${step.name}" gue terima: "${args.note}". Gue kerjakan ulang sekarang, hasilnya berhenti lagi di review final untuk persetujuanmu.`,
        });
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  redoStep: defineAction({
    description:
      "Owner taps Ulangi at the final review: discards the final step output so the CEO produces the final review again from scratch.",
    request: z.object({ taskId: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.tasks)
        .where(eq(schema.tasks.id, args.taskId))
        .limit(1);
      const task = rows[0];
      if (!task) throw new Error("Tugas tidak ditemukan.");
      const steps = await db
        .select()
        .from(schema.taskSteps)
        .where(eq(schema.taskSteps.taskId, task.id))
        .orderBy(asc(schema.taskSteps.stepIndex));
      const step = steps[task.currentStep];
      if (!step || step.status !== "menunggu_review") {
        throw new Error("Tidak ada hasil yang bisa diulangi.");
      }
      await db
        .update(schema.taskSteps)
        .set({ status: "proses", output: null, updatedAt: new Date() })
        .where(eq(schema.taskSteps.id, step.id));
      if (step.employeeId) {
        await setEmployeeStatus(db, step.employeeId, "working", task.id);
        // Redo teaches too: remember what was rejected, exactly once.
        await addMemory(db, {
          employeeId: step.employeeId,
          category: "kesalahan_dihindari",
          text: `Hasil langkah "${step.name}" tugas "${task.title}" diminta pemilik diulangi dari nol, jadi pendekatan itu jangan diulang: ${excerpt(step.output ?? "", 220)}`,
          source: "redo",
          taskId: task.id,
          stepId: step.id,
          dedupeKey: `verdict:redo:step:${step.id}:${hashText(step.output ?? "")}`,
        });
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  holdTask: defineAction({
    description:
      "Owner taps Tahan Dulu: pauses only this task's chain; all locked choices and completed step outputs are kept.",
    request: z.object({ taskId: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.tasks)
        .where(eq(schema.tasks.id, args.taskId))
        .limit(1);
      const task = rows[0];
      if (!task) throw new Error("Tugas tidak ditemukan.");
      if (task.status !== "berjalan") {
        throw new Error("Hanya tugas berjalan yang bisa ditahan.");
      }
      await db
        .update(schema.tasks)
        .set({ status: "ditahan", updatedAt: new Date() })
        .where(eq(schema.tasks.id, task.id));
      const steps = await db
        .select()
        .from(schema.taskSteps)
        .where(eq(schema.taskSteps.taskId, task.id));
      for (const s of steps) {
        if (s.employeeId) {
          const emp = (
            await db
              .select()
              .from(schema.employees)
              .where(eq(schema.employees.id, s.employeeId))
              .limit(1)
          )[0];
          if (emp && emp.currentTaskId === task.id) {
            await setEmployeeStatus(db, emp.id, "idle", null);
          }
        }
      }
      const ceo = await employeeByPreset(db, "ceo");
      await addMessage(db, {
        sender: "employee",
        employeeId: ceo?.id ?? null,
        taskId: task.id,
        text: `"${task.title}" gue tahan dulu. Semua pilihan terkunci dan hasil langkah yang sudah selesai aman tersimpan — lanjutkan kapan saja dari kartu tugas yang sama, nanti tim jalan otomatis lagi sampai review final.`,
      });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  cancelTask: defineAction({
    description: "Owner cancels this task's whole production chain.",
    request: z.object({ taskId: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.tasks)
        .where(eq(schema.tasks.id, args.taskId))
        .limit(1);
      const task = rows[0];
      if (!task) throw new Error("Tugas tidak ditemukan.");
      await db
        .update(schema.tasks)
        .set({ status: "dibatalkan", updatedAt: new Date() })
        .where(eq(schema.tasks.id, task.id));
      const all = await db.select().from(schema.employees);
      for (const emp of all) {
        if (emp.currentTaskId === task.id) {
          await setEmployeeStatus(db, emp.id, "idle", null);
        }
      }
      const ceo = await employeeByPreset(db, "ceo");
      await addMessage(db, {
        sender: "employee",
        employeeId: ceo?.id ?? null,
        taskId: task.id,
        text: `Rantai "${task.title}" dibatalkan. Tim berhenti dari tugas ini dan kembali siaga.`,
      });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addEmployeeMemory: defineAction({
    description:
      "Owner adds a note to one specific employee's own memory (catatan_owner by default), which then shapes that employee's chat and work.",
    request: z.object({
      employeeId: z.number().int().positive(),
      text: z.string().trim().min(1).max(600),
      category: z
        .enum([
          "pelajaran",
          "preferensi_owner",
          "kesalahan_dihindari",
          "pola_disetujui",
          "log_kerja",
          "catatan_owner",
        ])
        .default("catatan_owner"),
    }),
    response: z.object({ id: z.number(), created: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await ensureSeeded(db);
      const rows = await db
        .select()
        .from(schema.employees)
        .where(eq(schema.employees.id, args.employeeId))
        .limit(1);
      if (!rows[0]) throw new Error("Karyawan tidak ditemukan.");
      const saved = await addMemory(db, {
        employeeId: args.employeeId,
        category: args.category,
        text: args.text,
        source: "owner",
      });
      ctx.invalidateQueries();
      return saved;
    },
  }),

  deleteEmployeeMemory: defineAction({
    description: "Owner deletes one memory entry from an employee's brain.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true), deleted: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: true; deleted: boolean }> {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.employeeMemories)
        .where(eq(schema.employeeMemories.id, args.id))
        .limit(1);
      if (rows[0]) {
        await db
          .delete(schema.employeeMemories)
          .where(eq(schema.employeeMemories.id, args.id));
      }
      ctx.invalidateQueries();
      return { ok: true, deleted: Boolean(rows[0]) };
    },
  }),

  getEmployeeMemories: defineAction({
    description:
      "Loads one employee's full memory list (newest first), beyond the compact latest-entries summary in getState.",
    request: z.object({
      employeeId: z.number().int().positive(),
      limit: z.number().int().min(1).max(200).default(100),
    }),
    response: z.object({ memories: z.array(memoryOut) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await ensureSeeded(db);
      const rows = await db
        .select()
        .from(schema.employeeMemories)
        .where(eq(schema.employeeMemories.employeeId, args.employeeId))
        .orderBy(desc(schema.employeeMemories.id))
        .limit(args.limit);
      return {
        memories: rows.map((m) => ({
          id: m.id,
          category: m.category,
          text: m.text,
          source: m.source,
          taskId: m.taskId,
          createdAt: m.createdAt.toISOString(),
        })),
      };
    },
  }),
} satisfies ActionsModule;
