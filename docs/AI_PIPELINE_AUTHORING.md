# Panduan AI Membuat File Workflow (Pipeline) VSP

Dokumen ini menjadi spesifikasi resmi bagi asisten AI dan pengguna saat menyusun file definisi workflow agar langsung terbaca, lolos validasi graf, dan dapat dijalankan oleh **Visual Skill Pipeline Designer (VSP)**.

## 1. Lokasi File dan Cara VSP Membacanya

VSP mengenali pipeline melalui dua cara:
1. Menaruh file YAML di `<project_root>/pipelines/<slug>.yaml` (atau `.yml`). File otomatis terbaca saat proyek dibuka, saat tombol **Reindex** ditekan, atau oleh *workspace watcher*.
2. Mengimpor teks YAML atau JSON melalui menu **Import Pipeline** di tab **Pipelines** (atau endpoint `POST /api/v1/projects/{project_id}/pipelines/import`).

Jika pipeline memakai skill khusus, pastikan foldernya ada di `<project_root>/skills/<skill_slug>/SKILL.md` dengan frontmatter YAML minimal `name`, `description`, dan `version`. Jika pipeline memakai script lokal, taruh script di `<project_root>/scripts/` atau di dalam `<project_root>/skills/<skill_slug>/scripts/`.

## 2. Format Dasar File Pipeline (YAML dan JSON)

`parse_pipeline_payload()` di `engine/app/services/pipeline_service.py` membaca struktur objek berikut:

```yaml
name: Nama Pipeline
description: Deskripsi singkat tujuan workflow
version: "0.1.0"
nodes:
  - id: node_1
    node_type: prompt
    name: Input Awal
    skill_id: null
    skill: null
    provider_id: null
    position_x: 0
    position_y: 120
    config:
      prompt: "Mulai proses"
edges:
  - id: edge_1
    source_node_id: node_1
    target_node_id: node_2
    source_handle: output
    target_handle: input
    mapping: {}
```

### Aturan Kunci Field `nodes`

1. `id`: string unik dalam graf (1 sampai 64 karakter), misalnya `"brief"`, `"render_clips"`, `"qa_loop"`. Gunakan huruf kecil dan garis bawah agar mudah dirujuk melalui `nodes.<id>.text`.
2. `node_type` (atau alias `type`): wajib salah satu dari `prompt`, `skill`, `agent`, `script`, `approval`, `condition`, `merge`, `foreach`, `loop`, atau `group`.
3. `name`: nama node yang tampil di kanvas (1 sampai 255 karakter).
4. `skill` dan `skill_id`: untuk node `skill`, cukup isi `skill: <skill_slug>` (nama folder di `skills/<skill_slug>/`) dan isi `skill_id: null`. Jangan mengarang UUID. Saat YAML diindeks atau diimpor, VSP otomatis memetakan `skill` ke `skill_id` proyek.
5. `provider_id`: wajib diisi pada node `skill` dan `agent`. Gunakan ID provider bawaan `global-claude`, `global-gemini`, `global-kiro`, atau `global-antigravity` (atau ID custom provider yang aktif di proyek).
6. `position_x` dan `position_y`: koordinat kanvas dalam piksel. Beri jarak sekitar `280` sampai `320` pada sumbu `x` antar tahap agar node langsung rapi saat dibuka di editor visual.
7. `config`: objek JSON/YAML berisi pengaturan sesuai `node_type`.

### Aturan Kunci Field `edges`

1. `id`: string unik (1 sampai 64 karakter).
2. `source_node_id` (alias `source`) dan `target_node_id` (alias `target`): harus merujuk ke `id` node eksekusi (bukan bertipe `group`), tidak boleh menunjuk diri sendiri, dan tidak boleh membentuk siklus DAG.
3. `source_handle`: wajib cocok dengan `node_type` node asal:
   - `condition` hanya boleh memakai `"true"` atau `"false"`.
   - `loop` hanya boleh memakai `"body"` atau `"done"`.
   - Semua node eksekusi lain (`prompt`, `skill`, `agent`, `script`, `approval`, `merge`, `foreach`) wajib memakai `"output"`.
4. `target_handle`: selalu `"input"`.
5. `mapping`: objek opsional `{ "<target_key>": "<source_path>" }`. Bagian root sebelum titik pertama pada `<source_path>` harus terdaftar di `VALID_OUTPUT_FIELDS` node asal, atau memakai namespace Blackboard `nodes.<node_id>.<field>`, `shared.<key>`, atau `pipeline_input.<key>`.

## 3. Spesifikasi Konfigurasi dan Output Valid per `node_type`

Tabel berikut merangkum aturan validator di `engine/app/orchestration/graph.py`.

| `node_type` | Config Wajib | Config Opsional Penting | Field Output Valid untuk `edge.mapping` |
| :--- | :--- | :--- | :--- |
| `prompt` | `prompt` (atau `template`, tidak boleh kosong) | `default_input`, `cache_enabled` | `text`, `prompt`, `result`, `artifacts`, `*` |
| `skill` | `skill` / `skill_id`, `provider_id` | `context_mode` (`compact` / `mapped` / `full`), `output_format` (`text` / `json`), `output_schema`, `context_refs`, `resume_from_node_id`, `timeout_seconds`, `retry_count`, `retry_delay_seconds`, `continue_on_error`, `cache_enabled`, `default_input` | `text`, `json`, `exit_code`, `artifacts`, `stdout`, `result`, `summary`, `session_id`, `shared`, `*` |
| `agent` | `prompt` (tidak kosong), `provider_id` | Sama seperti `skill` | Sama seperti `skill` |
| `script` | `script_path` (relatif terhadap `project_root`, contoh `scripts/run.py` atau `skills/slug/scripts/run.py`) | `interpreter` (`python` / `node` / `bash` / `powershell`), `args`, `timeout_seconds`, `retry_count`, `continue_on_error`, `cache_enabled`, `context_refs` | `text`, `json`, `exit_code`, `artifacts`, `stdout`, `stderr`, `result`, `shared`, `*` |
| `condition` | `expression` (contoh `input.exit_code == 0`, `input.json.score >= 80`, `input.text contains "ok"`) | `default_input`, `cache_enabled` | `matched`, `branch`, `result`, `text`, `json`, `*` |
| `merge` | Tidak ada | `strategy` (`wait_all` / `wait_any` / `combine_json`), `cache_enabled` | `merged`, `items`, `text`, `json`, `artifacts`, `result`, `*` |
| `foreach` | Disarankan ada incoming edge, `default_input`, atau `items` | `items_path` (contoh `json.clips`), `max_parallel` (angka >= 1), `items` (array statis) | `items`, `count`, `results`, `text`, `json`, `artifacts`, `result`, `item`, `index`, `total`, `*` |
| `loop` | Tidak ada (`max_iterations` bawaan `3`) | `max_iterations` (bilangan bulat `1` sampai `50`), `until_expression` (contoh `input.json.passed == true`) | `iteration`, `iterations_run`, `converged`, `history`, `text`, `json`, `artifacts`, `result`, `*` |
| `approval` | Tidak ada | `message`, `require_comment` (`true` / `false`) | `approved`, `decision`, `comment`, `text`, `result`, `*` |
| `group` | Tidak ada | `width`, `height` | Tidak memiliki port eksekusi |

## 4. Aturan Khusus Graf `foreach` dan `loop`

Saat menyusun workflow kompleks, AI wajib mematuhi tiga aturan struktural berikut agar graf lolos validasi dan berjalan sesuai rancangan:

1. Scope `foreach`: semua node setelah `foreach` hingga sebelum node `merge` (atau hingga daun cabang jika tidak ada `merge`) dijalankan sekali per item secara paralel hingga `max_parallel`. Jika hasil seluruh item perlu digabung ke langkah berikutnya, tutup cabang `foreach` dengan node `merge` (warning `merge_single_branch` saat validasi bersifat informasional dan tetap valid dijalankan).
2. Scope `loop` (`body` dan `done` tidak boleh bertabrakan): node yang terhubung dari handle `body` dijalankan berulang hingga `until_expression` bernilai benar atau mencapai `max_iterations`. Cabang `body` tidak boleh memiliki jalur edge yang masuk ke cabang `done` (`loop_body_done_overlap`), karena langkah setelah loop berakhir harus ditarik dari handle `done`.
3. Akses input dan artifact di dalam `foreach` atau `loop`: script harus membaca input dari file `os.environ["VSP_NODE_INPUT_FILE"]` (bukan hanya `VSP_NODE_INPUT_JSON`), menulis file hasil ke `os.environ["VSP_ARTIFACT_DIR"]`, dan menyimpan file media besar lintas node di `os.environ["VSP_MEDIA_DIR"]`.

## 5. Aturan Menjaga Konteks dan Menghemat Token

1. Gunakan `context_mode: compact` sebagai default pada node `skill` dan `agent` supaya VSP menghapus duplikasi field dan menjaga pemakaian token tetap kecil.
2. Pada langkah yang menghasilkan data terstruktur untuk node berikutnya (daftar klip, status QA, konfigurasi render), atur `output_format: json` dan sertakan field `summary` serta `shared` bila perlu dibaca lintas tahap.
3. Jika node hilir berada setelah node `script` atau `merge` dan tetap membutuhkan data dari node awal, **jangan menyalin ulang seluruh prompt**. Tarik data seperlunya memakai `context_refs` (contoh `{"brief": "nodes.brief_node.json.summary", "brand": "shared.brand"}`) atau `edge.mapping` (`brief: nodes.brief_node.text`).
4. Untuk workflow panjang dengan proses berat (download, transkripsi, render FFmpeg), aktifkan `cache_enabled: true` pada node deterministik agar partial re-run tidak mengulang pekerjaan yang sudah berhasil.

## 6. Contoh Lengkap Pipeline YAML Valid

Contoh berikut menunjukkan workflow konten batch (membuat brief, memproses tiap klip secara paralel di `foreach`, melakukan iterasi QA di `loop`, lalu meminta persetujuan manusia) yang valid diimpor langsung ke VSP:

```yaml
name: Batch Content Generator
description: Pipeline contoh dengan Blackboard, ForEach, Loop QA, dan Approval
version: "0.1.0"
nodes:
  - id: brief_node
    node_type: prompt
    name: Campaign Brief
    position_x: 0
    position_y: 160
    config:
      prompt: "Buat 3 slide visual bertema {{pipeline_input.topic}}"
      cache_enabled: true

  - id: plan_skill
    node_type: skill
    name: Plan Slides
    skill_id: null
    skill: slide-planner
    provider_id: global-claude
    position_x: 300
    position_y: 160
    config:
      context_mode: compact
      output_format: json
      timeout_seconds: 120
      cache_enabled: true

  - id: split_slides
    node_type: foreach
    name: Each Slide
    position_x: 600
    position_y: 160
    config:
      items_path: json.slides
      max_parallel: 2

  - id: render_slide
    node_type: script
    name: Render HTML to PNG
    position_x: 900
    position_y: 160
    config:
      script_path: scripts/render_slide.py
      interpreter: python
      timeout_seconds: 90

  - id: collect_slides
    node_type: merge
    name: Collect Rendered Slides
    position_x: 1200
    position_y: 160
    config:
      strategy: wait_all

  - id: qa_loop
    node_type: loop
    name: Caption QA Loop
    position_x: 1500
    position_y: 160
    config:
      max_iterations: 3
      until_expression: input.json.passed == true

  - id: write_caption
    node_type: skill
    name: Draft Caption
    skill_id: null
    skill: caption-writer
    provider_id: global-gemini
    position_x: 1800
    position_y: 60
    config:
      context_mode: compact
      output_format: json
      context_refs:
        campaign_summary: nodes.plan_skill.json.summary
        brand: shared.brand

  - id: qa_check
    node_type: script
    name: Validate Caption Rules
    position_x: 2100
    position_y: 60
    config:
      script_path: scripts/check_caption.py
      interpreter: python

  - id: final_approval
    node_type: approval
    name: Publish Signoff
    position_x: 1800
    position_y: 280
    config:
      message: "Periksa hasil gambar dan caption sebelum dipublikasikan."
      require_comment: false

edges:
  - id: e1
    source_node_id: brief_node
    target_node_id: plan_skill
    source_handle: output
    target_handle: input
    mapping: {}
  - id: e2
    source_node_id: plan_skill
    target_node_id: split_slides
    source_handle: output
    target_handle: input
    mapping: {}
  - id: e3
    source_node_id: split_slides
    target_node_id: render_slide
    source_handle: output
    target_handle: input
    mapping: {}
  - id: e4
    source_node_id: render_slide
    target_node_id: collect_slides
    source_handle: output
    target_handle: input
    mapping: {}
  - id: e5
    source_node_id: collect_slides
    target_node_id: qa_loop
    source_handle: output
    target_handle: input
    mapping: {}
  - id: e6
    source_node_id: qa_loop
    target_node_id: write_caption
    source_handle: body
    target_handle: input
    mapping: {}
  - id: e7
    source_node_id: write_caption
    target_node_id: qa_check
    source_handle: output
    target_handle: input
    mapping: {}
  - id: e8
    source_node_id: qa_loop
    target_node_id: final_approval
    source_handle: done
    target_handle: input
    mapping: {}
```

## 7. Checklist Validasi untuk AI Sebelum Memberikan Output

Sebelum menyerahkan atau menulis file `.yaml` ke folder `pipelines/`, pastikan seluruh butir berikut terpenuhi:
1. Setiap node memiliki `id` unik, `node_type` valid, dan koordinat `position_x` / `position_y`.
2. Tidak ada siklus antar edge (kembali ke node sebelumnya dilarang; gunakan node `loop` dengan handle `body` dan `done`).
3. Setiap node `skill` merujuk ke slug skill yang ada (`skills/<slug>/SKILL.md`) dan `provider_id` yang valid.
4. Edge dari `condition` selalu memakai `source_handle` `"true"` atau `"false"`, dan edge dari `loop` selalu memakai `"body"` atau `"done"`.
5. Cabang `loop.body` terpisah sepenuhnya dari cabang `loop.done`.
6. Script Python yang dipanggil node `script` membaca `VSP_NODE_INPUT_FILE` dan menulis output file ke `VSP_ARTIFACT_DIR`.

## 8. Template Prompt untuk Pengguna

Pengguna dapat menyalin prompt berikut saat meminta AI membuatkan workflow VSP baru:

```text
Baca docs/AI_PIPELINE_AUTHORING.md terlebih dahulu.
Buatkan pipeline VSP dalam format YAML yang valid di pipelines/<nama>.yaml beserta file skill/script pendukungnya jika diperlukan.
Tujuan workflow: <jelaskan kebutuhan workflow di sini>.
Pastikan seluruh node_type, source_handle, target_handle, context_mode, dan edge.mapping mematuhi spesifikasi di docs/AI_PIPELINE_AUTHORING.md agar lolos validasi VSP tanpa error.
```
