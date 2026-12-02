# Leadership 101 2026 – Pendamping Peserta

Web app pendamping untuk acara **Leadership 101 2026 "Raising The Torch of Competence"** (Day-1 Sabtu 5 Desember, Day-2 Minggu 6 Desember 2026).
Berjalan di **Google Apps Script**, datanya disimpan di **Google Sheet**, jadi satu akun (nickname + password) bisa dipakai di HP, tablet, dan laptop (iOS, Android, Windows, macOS).

Fitur: ringkasan instruksi, dresscode head-to-toe cowok/cewek, ceklis barang per hari, jam datang (mulai dikurangi 15 menit), rundown tabel, penugasan dengan filter, kumpulan link, dan chatbot panduan tugas (AI maksimal 30%, dicek Turnitin).

## Link untuk peserta

**https://arizkyarjuna01-ship-it.github.io/leadership101-companion/**

Tampilan (`index.html`) disajikan lewat **GitHub Pages**, sedangkan data akun dan ceklis disimpan lewat **API Google Apps Script** (`Code.gs`, fungsi `doPost`) ke Google Sheet. Dengan begitu link bisa dibuka siapa saja di HP, tablet, dan laptop, tanpa terganggu masalah banyak akun Google.

## Isi repo

| File | Fungsi |
|---|---|
| `Code.gs` | Backend: `doPost` (API JSON), `doGet`, daftar/masuk, simpan data, sesi, batas percobaan login |
| `index.html` | Tampilan (satu file, tanpa framework). Memanggil API lewat `fetch` ke URL `/exec` (konstanta `API_URL`) |
| `appsscript.json` | Pengaturan proyek (zona waktu WIB, web app: jalankan sebagai pemilik, akses siapa saja) |

## Cara deploy (sekitar 3 menit, sekali saja)

1. Buka <https://script.google.com> → **Proyek baru**. Beri nama, misalnya `LD101 Pendamping`.
2. Di editor, ganti isi `Code.gs` dengan isi file `Code.gs` di repo ini.
3. (Hanya perlu bila ingin memakai link `/exec` langsung) Klik **+** di samping "File" → **HTML** → beri nama persis `index` → tempel isi `index.html`. Untuk GitHub Pages file ini tidak wajib.
4. (Opsional tapi disarankan) Buka **Pengaturan proyek** → centang **Tampilkan file manifes "appsscript.json" di editor**, lalu ganti isinya dengan `appsscript.json` dari repo.
5. Klik **Terapkan (Deploy) → Deployment baru** → ikon roda gigi → **Aplikasi web**.
   - Jalankan sebagai: **Saya**
   - Yang memiliki akses: **Siapa saja**
6. Klik **Terapkan**, setujui izin Google (Spreadsheet dan Drive untuk membuat database). Jika muncul "Google belum memverifikasi aplikasi ini", pilih **Lanjutan → Buka (tidak aman)**; ini skripmu sendiri.
7. Salin **URL aplikasi web** yang berakhiran `/exec`, tempel ke `API_URL` di `index.html`, lalu unggah `index.html` ke repo ini (Settings → Pages → Deploy from branch `main` / root). Link GitHub Pages itulah yang dibagikan ke peserta.

Database dibuat otomatis saat orang pertama mendaftar: spreadsheet **"LD101 Pendamping - Database"** di Google Drive-mu dengan tiga sheet `Users`, `Data`, `Sessions`.

## Update versi

Ubah kode di editor → **Terapkan → Kelola deployment** → ikon pensil → **Versi: Versi baru** → **Terapkan**. Link `/exec` tetap sama.

## Catatan admin

- **Lupa password**: buka sheet `Users`, hapus baris nickname orang itu (dan baris miliknya di `Data`), lalu minta dia daftar ulang.
- Password disimpan sebagai hash SHA-256 bergaram (300 putaran), bukan teks asli. Sesi berlaku 90 hari. Enam kali salah dalam 10 menit mengunci sementara nickname itu.
- Riwayat chatbot hanya disimpan di perangkat, tidak dikirim ke server.
- Kuota gratis Apps Script cukup untuk ratusan peserta; semua penyimpanan memakai kunci (`LockService`) agar tidak bentrok.
- Setiap mengubah `Code.gs`, buat versi deployment baru agar `doPost` ikut diperbarui. Jangan membagikan link editor (`script.google.com/...`) atau Google Sheet database ke peserta.

## Pakai clasp (opsional)

```bash
npm i -g @google/clasp
clasp login
clasp create --type webapp --title "LD101 Pendamping"
clasp push
clasp deploy
```

## Ubah konten

Semua data acara (rundown, dresscode, tugas, link) ada di bagian `DAYS`, `TASKS`, dan `LINKS` pada `index.html`. Jika panduan berubah, edit di sana lalu deploy versi baru.
