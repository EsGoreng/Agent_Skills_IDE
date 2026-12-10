# Panduan Workflow dan Arsitektur Eksekusi VSP

Dokumen ini menjelaskan cara **Visual Skill Pipeline Designer (VSP)** merancang, memvalidasi, dan menjalankan workflow berbasis DAG untuk pengguna non-teknis, pengembang, maupun agen AI yang bekerja di repositori ini.

## Ringkasan Konsep (Versi Non-Teknis)

Bayangkan workflow di VSP seperti **kerja tim estafet di kantor**. Kamu menggambar alur kotak-kotak di kanvas, lalu menekan tombol **Run** agar komputer mengerjakannya langkah demi langkah sesuai garis panah.

### Peran Tiap Kotak (Node)

Setiap kotak adalah satu petugas dengan tugas khusus:
- `Prompt` menyiapkan catatan atau perintah awal.
- `Skill` memanggil asisten AI yang dibekali buku panduan kerja (`SKILL.md`).
- `Agent` memanggil asisten AI dengan instruksi singkat langsung di kotak itu.
- `Script` menjalankan mesin otomatis di komputer (seperti pemotong video FFmpeg atau pengubah HTML menjadi gambar) tanpa memakai kuota AI.
- `Condition` menjadi percabangan (jika memenuhi syarat lanjut ke jalur A, jika tidak ke jalur B).
- `ForEach` memecah satu daftar pekerjaan (misalnya 8 klip video) agar dikerjakan satu per satu atau paralel.
- `Merge` mengumpulkan hasil dari banyak cabang menjadi satu.
- `Loop` mengulang langkah perbaikan sampai hasilnya lolos pengecekan atau mencapai batas ulang.
- `Approval` menghentikan alur sementara sampai kamu meninjau hasilnya dan menekan setuju atau tolak.

### Papan Tulis Bersama dan Penyimpanan Berkas

Setiap petugas AI di kotak baru bekerja dengan ingatan segar dari nol. Supaya petugas terakhir tidak lupa instruksi dari petugas pertama (meski di tengahnya ada mesin `Script`), VSP menempelkan catatan penting setiap langkah di papan tulis bersama (`context.json`). Berkas berukuran besar seperti video, gambar, atau halaman HTML tidak ditempelkan mentah-mentah ke catatan pesan; berkas itu disimpan di folder proyek, lalu petugas hanya saling memberi alamat berkasnya.

### Pilihan Ketebalan Catatan untuk AI (`context_mode`)

1. `compact` (bawaan): petugas berikutnya menerima catatan hasil kerja yang sudah dirapikan dari langkah sebelumnya tanpa pengulangan. Hemat kuota dan cocok untuk hampir semua alur.
2. `mapped`: petugas berikutnya hanya menerima beberapa poin spesifik yang kamu minta (misalnya judul dan alamat gambar saja). Paling hemat biaya dan rapi.
3. `full`: seluruh catatan mentah dari semua petugas sejak langkah pertama ditumpuk sekaligus. Cocok hanya saat melacak kesalahan, karena pemakaian kuota AI paling boros.

### Hemat Waktu saat Mengulang

Jika langkah ke-6 gagal di tengah jalan, kamu tidak perlu mengulang proses dari langkah pertama. Fitur **Re-run Failed** atau **Re-run From This Node** melanjutkan pekerjaan dari titik yang bermasalah, sedangkan **Enable Step Cache** melewatkan langkah yang bahan dan pengaturannya tidak berubah.

## 1. Struktur Workspace Portabel

VSP menyimpan definisi proyek di filesystem (*Portable Workspace Truth*) sehingga proyek dapat dibuka ulang di mesin lain atau dikelola dengan Git tanpa bergantung pada satu database SQLite:

```text
<project_root>/
├── .vsp/config.yaml                # Pengaturan proyek (nama, default_provider, max_concurrency)
├── skills/<slug>/SKILL.md          # Paket instruksi agen + file pendukung (scripts/, assets/)
├── pipelines/<slug>.yaml           # Definisi graf workflow (nodes, edges, mapping, config)
├── scripts/                        # Script Python/Node/Bash/PowerShell untuk node script
└── workspace/
    ├── media/                      # Folder media bersama lintas eksekusi (VSP_MEDIA_DIR)
    ├── cache/<pipeline_id>/<node>/ # Cache hasil node deterministik (cache_enabled: true)
    └── executions/<execution_id>/
        ├── checkpoint.json         # Snapshot status node untuk pause/resume/recovery
        ├── context.json            # Execution Blackboard (nodes, shared state, manifest artifact)
        └── <node_id>/
            ├── input.json          # Payload input lengkap node (VSP_NODE_INPUT_FILE)
            ├── logs/               # stdout.log dan stderr.log
            └── artifacts/          # Output file node (VSP_ARTIFACT_DIR)
```

## 2. Daftar Jenis Node dan Port Output

Setiap node eksekusi di `engine/app/nodes/` menjalankan satu kontrak `BaseNodeRuntime`:

| `node_type` | Fungsi | Port Output (`source_handle`) | Konfigurasi Utama |
| :--- | :--- | :--- | :--- |
| `prompt` | Menghasilkan teks statis atau interpolasi template (`{{text}}`, `{{nodes.<id>.text}}`, `{{shared.<key>}}`). | `output` | `prompt`, `cache_enabled` |
| `skill` | Memuat `skills/<slug>/SKILL.md` dan mengirimkannya ke CLI provider lokal. | `output` | `skill_id`, `provider_id`, `context_mode`, `output_format`, `output_schema`, `resume_from_node_id`, `context_refs`, `cache_enabled` |
| `agent` | Menjalankan prompt instruksi langsung ke CLI provider lokal tanpa `SKILL.md`. | `output` | `prompt`, `provider_id`, `context_mode`, `output_format`, `output_schema`, `resume_from_node_id`, `context_refs`, `cache_enabled` |
| `script` | Menjalankan script lokal (`python`, `node`, `bash`, `powershell`) di `project_root`. | `output` | `script_path`, `interpreter`, `args`, `timeout_seconds`, `cache_enabled` |
| `condition` | Mengevaluasi ekspresi boolean aman tanpa `eval()` untuk bercabang. | `true`, `false` | `expression` (contoh: `input.exit_code == 0`) |
| `merge` | Menggabungkan cabang paralel atau hasil fan-out `foreach`. | `output` | `strategy` (`wait_all`, `wait_any`, `combine_json`) |
| `foreach` | Memecah daftar item menjadi eksekusi paralel untuk subgraph di depannya (ditutup oleh `merge` atau leaf). | `output` | `items_path` (contoh: `json.clips`), `max_parallel`, `items` |
| `loop` | Menjalankan subgraph `body` secara berulang hingga kondisi terpenuhi atau mencapai batas iterasi. | `body`, `done` | `max_iterations` (1 sampai 50), `until_expression` |
| `approval` | Menjeda pipeline untuk keputusan manusia (`approved` / `rejected`). | `output` | `message`, `require_comment` |
| `group` | Kontainer visual di kanvas React Flow (tidak dieksekusi scheduler). | Tidak ada | `width`, `height` |

## 3. Cara Jembatan Data dan Konteks Bekerja

### A. Resolusi Input Antar Node (`resolve_node_input`)

Saat sebuah node siap dijalankan, `engine/app/orchestration/resolver.py` menyusun `node_input` dari dua sumber utama. Pertama, untuk pengirim langsung (`incoming_edges`) tanpa mapping eksplisit, engine menyalin `text`, `json`, `exit_code`, `artifacts`, `stdout`, `result`, `approved`, serta variabel loop (`item`, `index`, `total`, `iteration`, `history`). Jika pengirim langsung lebih dari satu, field `text` digabung dengan baris baru.

Kedua, seluruh output node yang sudah selesai tersimpan di Execution Blackboard (`context.json`) pada kunci `nodes.<node_id>`, sedangkan state global eksekusi tersimpan di `shared`. Node tetap dapat membaca konteks dari node awal meskipun melewati node perantara (misalnya `script`) melalui tiga cara:
- Mengisi `edge.mapping` dengan path sumber `nodes.<node_id>.text`, `nodes.<node_id>.json.title`, `shared.brand`, atau `pipeline_input.topic`.
- Mengatur `context_refs` pada `node.config` sebagai objek (misalnya `{"brief": "nodes.brief_node.text", "brand": "shared.brand"}`) atau daftar path untuk menarik field tertentu tanpa menambah garis edge di kanvas.
- Menulis placeholder `{{nodes.<node_id>.text}}` atau `{{shared.<key>}}` di dalam node `prompt`.

### B. Pembaruan `shared` State dari Node

Jika output JSON sebuah node (`script`, `skill`, atau `agent` dengan `output_format: "json"`) menyertakan objek `"shared": {"brand": "Nama"}`, scheduler otomatis menggabungkannya ke `context.json` (`store.shared`) agar tersedia untuk seluruh node berikutnya.

### C. Efisiensi Token (`context_mode` dan Deduplikasi)

Secara bawaan, node `skill` dan `agent` memakai `context_mode: "compact"`. Pada mode ini, field duplikat (`stdout`, `result`, dan pengulangan `text`) dibuang dari JSON prompt agar tidak terkirim dua sampai tiga kali. Jika nilai teks melebihi batas inline (`max_inline_chars`, bawaan `16000`), prompt hanya menerima potongan awal beserta pointer ke file `input.json` lengkap.

Dua mode lain juga tersedia di inspector node: `mapped` hanya mengirim field hasil mapping, `pipeline_input`, dan `artifacts` (paling hemat token ketika node hanya butuh poin tertentu), sedangkan `full` mengirim seluruh struktur `upstream` dan `nodes` tanpa pemotongan (cocok untuk debugging).

### D. Pengiriman Payload Besar dan *Pass-by-Reference*

Sebelum node berjalan, scheduler menulis seluruh `node_input` ke `workspace/executions/<execution_id>/<node_id>/input.json` dan menyuntikkan path-nya ke environment variable `VSP_NODE_INPUT_FILE`.

Pada node `script`, nilai `VSP_NODE_INPUT_JSON` dibatasi maksimal 16.000 karakter agar aman dari batas ukuran environment variable Windows (~32 KB). Jika payload melebihi batas tersebut, `VSP_NODE_INPUT_JSON` berisi `{"_truncated": true, "input_file": "..."}` sehingga script cukup membaca file dari `VSP_NODE_INPUT_FILE`. Di sisi AI CLI, adapter `claude`, `gemini`, `antigravity`, dan `generic` otomatis mengalihkan prompt panjang (`> 4000` karakter di Windows atau `> 24000` karakter) ke `stdin` alih-alih argumen command line `-p`.

### E. *Session Resume* vs Sesi Baru

Secara bawaan setiap node `skill` dan `agent` berjalan sebagai proses CLI baru (*stateless*). Untuk melanjutkan konteks percakapan provider yang sama (misalnya dua node Claude atau Antigravity berurutan), pilih node asal pada kolom **Resume CLI Session From** (`resume_from_node_id`) di inspector. Untuk pipeline panjang atau lintas provider, pertahankan sesi baru dan andalkan Blackboard bersama JSON ringkas agar pemakaian token tetap terkendali.

## 4. Menggunakan Script di dalam Folder Skill

Jika kamu memiliki folder `skills/<slug>/` yang berisi `SKILL.md` beserta script Python atau aset pendukung lain, fitur import skill akan menyalin seluruh isi folder tersebut ke `skills/<slug>/` proyek.

Ada dua cara menjalankan script di dalam folder skill tersebut saat workflow dieksekusi:
1. Melalui node `skill` (dijalankan oleh AI CLI): engine hanya menyisipkan teks `SKILL.md` ke prompt dengan `working_dir` di `project_root`. Sebutkan path relatif script secara jelas di dalam `SKILL.md` (contoh: `python skills/<slug>/scripts/render.py`), lalu atur provider ke `permission_profile` **`workspace-write`** atau **`full-access`** agar CLI diizinkan menjalankan script dan menulis file.
2. Melalui node `script` langsung (tanpa AI dan tanpa memakan token): isi `script_path` dengan `skills/<slug>/scripts/render.py`. Cara ini deterministik, lebih cepat, dan membaca `VSP_NODE_INPUT_FILE`, `VSP_ARTIFACT_DIR`, serta `VSP_MEDIA_DIR` secara langsung.

## 5. Panduan Penggunaan Workflow

### Langkah Dasar Membuat Pipeline

1. Buka tab **Skills** untuk membuat atau mengimpor `SKILL.md`, lalu buka tab **Providers** untuk memastikan CLI lokal (`claude`, `gemini`, `kiro`, `antigravity`, atau custom CLI) terdeteksi dan terautentikasi.
2. Buka tab **Pipelines**, tambahkan node dari palet, sambungkan handle output ke `input`, lalu atur konfigurasi di panel inspector kanan (termasuk `context_mode`, `output_format`, atau `edge.mapping` saat mengklik garis edge).
3. Klik **Validate** untuk memeriksa siklus DAG, referensi skill/provider, dan port (`true`/`false` pada `condition`, `body`/`done` pada `loop`), lalu klik **Save** untuk menyimpan ke `pipelines/<slug>.yaml`.
4. Klik **Run** untuk memicu eksekusi dan memantau status node, log streaming `stdout`/`stderr`, serta preview artifact di tab **Executions**.

### Pola A: Pipeline Konten Visual (Aset HTML ke Gambar)

1. Node `skill` pertama (`output_format: json`) menghasilkan JSON ringkas berisi `summary`, `slides`, dan `shared.brand`.
2. Node `skill` kedua (`workspace-write`) mengisi template HTML di folder proyek lalu menulis file HTML ke `workspace/` atau `VSP_ARTIFACT_DIR`, dan mengembalikan daftar path di JSON.
3. Node `script` render membaca daftar file HTML dari `VSP_NODE_INPUT_FILE`, merender PNG/JPG ke `VSP_ARTIFACT_DIR`, dan mencetak ringkasan path output.
4. Node `skill` caption atau QA memakai `context_refs` atau `{{nodes.<brief_id>.json.summary}}` dan `{{shared.brand}}` agar tetap mengetahui brief awal tanpa tertimpa log script render.

### Pola B: Pipeline Panjang dan Batch Media (YouTube Clipper atau FFmpeg)

1. Node analisis menyimpan video sumber dan transkrip di `VSP_MEDIA_DIR` (`workspace/media/`), lalu menghasilkan array segmen di `json.clips`.
2. Node `foreach` (`items_path: json.clips`, `max_parallel: 2`) memicu cabang di depannya secara paralel untuk setiap klip. Tiap item menerima `item`, `index`, dan `total` di `input.json`, dengan folder log dan artifact terisolasi di `workspace/executions/<id>/<node_id>/item_<idx>/`.
3. Node `script` FFmpeg di dalam `foreach` membaca `VSP_NODE_INPUT_FILE`, memotong klip dari `VSP_MEDIA_DIR`, lalu menaruh hasil render ke `VSP_ARTIFACT_DIR`.
4. Node `merge` (`wait_all`) menutup cabang `foreach` dan mengumpulkan seluruh output serta artifact dari semua item menjadi satu payload.
5. Node `loop` menghubungkan port `body` ke rangkaian `Skill -> QA Check` hingga ekspresi `until_expression` (misal `input.json.passed == true`) bernilai benar atau `max_iterations` tercapai, lalu keluar melalui port `done` ke langkah publikasi atau `approval`.

### Step Caching dan Partial Re-run

Centang **Enable Step Cache** (`cache_enabled: true`) pada node `prompt`, `skill`, `agent`, `script`, `condition`, atau `merge` untuk melewati eksekusi ulang jika input, config, dan checksum skill identik serta file artifact masih ada di disk.

Saat eksekusi gagal atau dihentikan di tengah jalan, buka tab **Executions** lalu klik **Re-run Failed** untuk mengulang node yang gagal beserta turunannya, atau pilih node tertentu dan klik **Re-run From This Node** untuk mengulang mulai dari titik tersebut tanpa menjalankan ulang node upstream yang sudah `succeeded`.

## 6. Referensi Cepat untuk AI dan Script Otomasi

### Environment Variable Runtime

| Variabel | Tersedia di | Isi |
| :--- | :--- | :--- |
| `VSP_PROJECT_ROOT` | `script` | Path absolut akar proyek. |
| `VSP_EXECUTION_ID` | `script` | ID eksekusi aktif. |
| `VSP_NODE_ID` | `script` | ID node aktif. |
| `VSP_ARTIFACT_DIR` | `script`, `skill`, `agent` | Direktori tempat menyimpan file hasil agar otomatis tercatat sebagai artifact. |
| `VSP_NODE_INPUT_FILE` | `script`, `skill`, `agent` | Path absolut ke `input.json` (gunakan ini untuk membaca payload besar). |
| `VSP_NODE_INPUT_JSON` | `script` | JSON string `node_input` (maksimal 16.000 karakter; gunakan `VSP_NODE_INPUT_FILE` jika `_truncated: true`). |
| `VSP_MEDIA_DIR` | `script`, `skill`, `agent` | Path ke `<project_root>/workspace/media` untuk menyimpan file media besar lintas node. |

### Contoh Membaca Input dan Menulis Artifact di Script Python

```python
import json
import os
from pathlib import Path

node_input = json.loads(Path(os.environ["VSP_NODE_INPUT_FILE"]).read_text(encoding="utf-8"))
artifact_dir = Path(os.environ["VSP_ARTIFACT_DIR"])
artifact_dir.mkdir(parents=True, exist_ok=True)

item = node_input.get("item")
brief = node_input.get("nodes", {}).get("brief_node", {}).get("text", "")

out_file = artifact_dir / "result.txt"
out_file.write_text(f"Processed: {item}\nBrief: {brief}\n", encoding="utf-8")

# Cetak JSON ke stdout agar bisa dipakai kondisi atau mapping node berikutnya
print(json.dumps({
    "summary": f"Selesai memproses {item}",
    "shared": {"last_item": item},
    "passed": True,
}))
```

### Endpoint REST Eksekusi Terkait

- `POST /api/v1/projects/{project_id}/pipelines/{pipeline_id}/execute` untuk memulai eksekusi baru.
- `GET /api/v1/projects/{project_id}/executions/{execution_id}` untuk membaca status node, output, dan daftar artifact.
- `GET /api/v1/projects/{project_id}/executions/{execution_id}/context` untuk membaca `context.json` Blackboard.
- `POST /api/v1/projects/{project_id}/executions/{execution_id}/rerun` dengan body `{"from_node_id": "...", "retry_failed": true}` untuk partial re-run.
- `POST /api/v1/projects/{project_id}/executions/{execution_id}/resume` dengan body `{"retry_failed": true}` untuk melanjutkan eksekusi yang terjeda.
