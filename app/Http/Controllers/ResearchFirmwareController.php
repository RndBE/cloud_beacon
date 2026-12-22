<?php

namespace App\Http\Controllers;

use App\Models\DeviceModel;
use App\Models\ResearchFirmware;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Firmware riset dan firmware rescue — dikelola dari kartu tiap model di halaman
 * Models (`production/models`); tidak ada halaman tersendiri.
 *
 * Kartu model memegang SATU slot firmware per model: "Firmware Rilis", yang
 * dipakai semua unit lapangan. Build percobaan R&D ("Firmware Riset") dan image
 * jaring pengaman ("Firmware Rescue") hidup berdampingan di bawahnya: banyak
 * build per model, satu build riset ditandai aktif. Datanya hanya dikirim ke
 * halaman Models untuk pengguna yang berhak (lihat `payload()`).
 *
 * Controller ini TIDAK memasang firmware ke logger. Tugasnya berhenti di
 * menerbitkan file .bin di folder yang device unduh, lalu menampilkan versi
 * dan nama filenya; tim R&D yang mengirim sendiri perintah OTA lewat MQTT
 * ke unit uji. Karena itu tidak ada pemindahan kanal per logger di sini.
 *
 * Semua route di sini dijaga `permission:production.firmware-research`, yang
 * sengaja tidak diberikan ke role mana pun — jadi praktis superadmin-only.
 *
 * Batasan device (protokol §3.26) yang membentuk semua validasi di bawah:
 * logger menyusun URL-nya sendiri sebagai
 * `http://be-stesy.cloud/firmware/models/{file}`, `file` wajib plain filename
 * `.bin` tanpa path separator, nilainya wajib `ver + ".bin"`, dan prefix model
 * di dalam `ver` divalidasi oleh firmware. Karena itu build riset menumpang di
 * folder yang sama dengan production, dan satu-satunya pembeda adalah versinya.
 */
class ResearchFirmwareController extends Controller
{
    /** Folder yang device unduh — sama dengan production, bukan pilihan kita. */
    private const FIRMWARE_DIR = 'firmware/models';

    /**
     * Data firmware riset satu model untuk kartu di halaman Models. Hanya
     * dipanggil untuk pengguna yang punya `production.firmware-research`;
     * model harus sudah memuat relasi `researchFirmwares` (+ `uploader`).
     */
    public static function payload(DeviceModel $model): array
    {
        $controller = new self();

        return [
            'supportsRescue' => (bool) $model->supports_rescue,
            'versionPrefix' => $controller->versionPrefix($model, ResearchFirmware::KIND_RISET),
            'rescuePrefix'  => $controller->versionPrefix($model, ResearchFirmware::KIND_RESCUE),
            'builds'        => $model->researchFirmwares->map(fn (ResearchFirmware $build) => [
                'id'           => $build->id,
                'version'      => $build->version,
                'kind'         => $build->kind,
                'sha256'       => $build->sha256,
                'knownGood'    => $build->known_good,
                'fileName'     => $build->file_name,
                'fileSize'     => $build->file_size,
                'fileUrl'      => asset($build->file_path),
                'notes'        => $build->notes,
                'isActive'     => $build->is_active,
                'uploaderName' => $build->uploader?->name,
                'createdAt'    => $build->created_at?->format('Y-m-d H:i'),
            ])->values(),
        ];
    }

    public function store(Request $request): RedirectResponse
    {
        $validated = $request->validate([
            'device_model_id' => 'required|integer|exists:device_models,id',
            // Versi OTA lengkap seperti yang device terima, mis. "BL-1100-v9.0.1".
            'version'         => ['required', 'string', 'max:100', 'regex:/^[A-Za-z0-9][A-Za-z0-9._-]*$/'],
            'kind'            => 'nullable|in:riset,rescue',
            'notes'           => 'nullable|string|max:2000',
            'firmware_file'   => 'required|file|max:51200',
        ], [
            'version.regex' => 'Versi hanya boleh berisi huruf, angka, titik, strip dan garis bawah.',
        ]);

        $model   = DeviceModel::findOrFail($validated['device_model_id']);
        $version = $validated['version'];
        $file    = $request->file('firmware_file');
        $kind    = $validated['kind'] ?? ResearchFirmware::KIND_RISET;

        if ($kind === ResearchFirmware::KIND_RESCUE && ! $model->supports_rescue) {
            return back()->withInput()->withErrors([
                'kind' => "Model {$model->name} tidak memiliki Firmware Rescue.",
            ]);
        }

        if (strtolower($file->getClientOriginalExtension()) !== 'bin') {
            return back()->withInput()->withErrors([
                'firmware_file' => 'Firmware OTA harus berupa file .bin.',
            ]);
        }

        // Device menolak GET kalau prefix di `ver` tidak cocok dengan dirinya,
        // jadi tolak di sini supaya kesalahan ketik tidak baru ketahuan setelah
        // perintah terkirim ke alat di lapangan. Penamaan (ditetapkan tim R&D):
        // riset `BL1100r-v2.2.3`, rescue `rescue_BL1100`.
        $prefix = $this->versionPrefix($model, $kind);
        if (!str_starts_with(strtolower($version), strtolower($prefix))) {
            return back()->withInput()->withErrors([
                'version' => "Versi harus diawali \"{$prefix}\" supaya diterima logger {$model->name}.",
            ]);
        }

        if (ResearchFirmware::where('device_model_id', $model->id)->where('version', $version)->exists()) {
            return back()->withInput()->withErrors([
                'version' => 'Versi riset ini sudah ada. Hapus dulu build lama, atau naikkan nomor versinya.',
            ]);
        }

        $fileName   = $version . '.bin';
        $directory  = public_path(self::FIRMWARE_DIR);
        $targetPath = $directory . DIRECTORY_SEPARATOR . $fileName;

        if (!is_dir($directory)) {
            mkdir($directory, 0755, true);
        }

        // File riset menumpang di folder production, jadi tabrakan nama berarti
        // menimpa rilis yang dipakai unit lapangan. Tolak, jangan timpa.
        if (file_exists($targetPath)) {
            return back()->withInput()->withErrors([
                'version' => "File {$fileName} sudah ada di folder firmware. Pakai nomor versi riset yang belum dipakai.",
            ]);
        }

        // Dihitung sebelum file baru dibuat: build pertama untuk sebuah model
        // langsung aktif, supaya logger yang dipindah ke kanal riset punya
        // sesuatu untuk diunduh tanpa langkah tambahan.
        // Rescue tidak pernah aktif: ia hanya dipasang dengan sengaja.
        $isFirstBuild = $kind === ResearchFirmware::KIND_RISET
            && !ResearchFirmware::where('device_model_id', $model->id)
                ->where('kind', ResearchFirmware::KIND_RISET)->exists();

        $file->move($directory, $fileName);

        // Protokol OTA hanya mengecek Content-Length; hash ini bukti isi file.
        $sha256 = hash_file('sha256', $targetPath);

        ResearchFirmware::create([
            'device_model_id' => $model->id,
            'version'         => $version,
            'kind'            => $kind,
            'sha256'          => $sha256,
            'file_name'       => $fileName,
            'file_path'       => self::FIRMWARE_DIR . '/' . $fileName,
            'file_size'       => filesize($targetPath) ?: null,
            'notes'           => $validated['notes'] ?? null,
            'is_active'       => $isFirstBuild,
            'uploaded_by'     => auth()->id(),
        ]);

        return redirect()->route('production.models.index')
            ->with('success', ($kind === ResearchFirmware::KIND_RESCUE ? 'Firmware rescue ' : 'Firmware riset ') . "{$version} diunggah.");
    }

    /** Jadikan satu build sebagai build riset aktif untuk modelnya. */
    public function activate(int $id): RedirectResponse
    {
        $build = ResearchFirmware::findOrFail($id);

        if ($build->isRescue()) {
            return back()->with('error', 'Build rescue tidak bisa dijadikan aktif; pasang lewat perintah OTA secara sengaja.');
        }

        DB::transaction(function () use ($build) {
            ResearchFirmware::where('device_model_id', $build->device_model_id)
                ->update(['is_active' => false]);
            $build->update(['is_active' => true]);
        });

        return back()->with('success', "Build riset {$build->version} dijadikan aktif.");
    }

    /** Tandai/lepas tanda "known-good" setelah tim R&D menguji build di unit meja. */
    public function toggleKnownGood(int $id): RedirectResponse
    {
        $build = ResearchFirmware::findOrFail($id);
        $build->update(['known_good' => !$build->known_good]);

        return back()->with('success', $build->known_good
            ? "Build {$build->version} ditandai known-good."
            : "Tanda known-good build {$build->version} dilepas.");
    }

    public function destroy(Request $request, int $id): RedirectResponse
    {
        $build = ResearchFirmware::findOrFail($id);

        // Rescue adalah jaring pengaman: hapus hanya jika versinya diketik ulang.
        if ($build->isRescue() && trim((string) $request->input('confirm')) !== $build->version) {
            return back()->with('error', "Ketik versi {$build->version} persis untuk menghapus build rescue.");
        }

        $path = public_path($build->file_path);
        if (is_file($path)) {
            @unlink($path);
        }

        $version = $build->version;
        // Logger yang dipin ke build ini ikut dilepas lewat FK nullOnDelete, jadi
        // mereka jatuh kembali ke build riset yang aktif.
        $build->delete();

        return back()->with('success', "Build riset {$version} dihapus.");
    }

    /**
     * Prefix versi untuk sebuah model dan jenis build. Nama model di DB
     * berstrip ("BL-1100"); penamaan R&D membuang stripnya:
     *   riset  → "BL1100r-v"  (lalu nomor versi, mis. BL1100r-v2.2.3)
     *   rescue → "rescue_BL1100"
     * Prefix riset sengaja berbeda dari production ("BL-1100-v"), jadi nama
     * file riset tidak mungkin menimpa rilis production.
     */
    private function versionPrefix(DeviceModel $model, string $kind): string
    {
        $compact = preg_replace('/[^A-Za-z0-9]/', '', $model->name);

        return $kind === ResearchFirmware::KIND_RESCUE
            ? 'rescue_' . $compact
            : $compact . 'r-v';
    }
}
