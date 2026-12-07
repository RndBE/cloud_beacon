<?php

namespace App\Http\Controllers;

use App\Models\ActivityLog;
use App\Models\DeviceModel;
use App\Models\Logger;
use App\Models\ResearchFirmware;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Inertia\Response;

/**
 * Firmware riset — halaman terpisah dari katalog model (production).
 *
 * Halaman model (`production/models`) memegang SATU slot firmware per model:
 * rilis yang dipakai semua unit lapangan. Halaman ini memegang build percobaan
 * R&D: banyak build hidup berdampingan, satu ditandai aktif, dan tiap logger
 * boleh dipindah ke kanal riset satu per satu.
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

    public function index(): Response
    {
        $models = DeviceModel::with([
            'researchFirmwares' => fn ($query) => $query
                ->with('uploader:id,name')
                ->withCount('loggers')
                ->orderByDesc('created_at'),
        ])
            ->orderBy('name')
            ->get()
            ->map(fn (DeviceModel $model) => [
                'id'                => $model->id,
                'name'              => $model->name,
                'productionVersion' => $model->firmware_version,
                'versionPrefix'     => $this->versionPrefix($model),
                'builds'            => $model->researchFirmwares->map(fn (ResearchFirmware $build) => [
                    'id'           => $build->id,
                    'version'      => $build->version,
                    'fileName'     => $build->file_name,
                    'fileSize'     => $build->file_size,
                    'fileUrl'      => asset($build->file_path),
                    'notes'        => $build->notes,
                    'isActive'     => $build->is_active,
                    'pinnedCount'  => $build->loggers_count,
                    'uploaderName' => $build->uploader?->name,
                    'createdAt'    => $build->created_at?->format('Y-m-d H:i'),
                ])->values(),
            ]);

        // 59 logger di produksi saat ini — cukup kecil untuk dikirim utuh, jadi
        // pemilihan unit bisa dilakukan di klien tanpa endpoint pencarian.
        $loggers = Logger::query()
            ->with('researchFirmware:id,version')
            ->orderBy('name')
            ->get()
            ->map(fn (Logger $logger) => [
                'id'               => $logger->id,
                'name'             => $logger->name,
                'deviceIdentifier' => $logger->device_identifier,
                'model'            => $logger->model,
                'status'           => $logger->status,
                'firmwareVersion'  => $logger->firmware_version,
                'channel'          => $logger->firmware_channel ?: Logger::FIRMWARE_CHANNEL_PRODUCTION,
                'pinnedBuildId'    => $logger->research_firmware_id,
                'pinnedVersion'    => $logger->researchFirmware?->version,
            ]);

        return Inertia::render('production/research-firmware', [
            'models'  => $models,
            'loggers' => $loggers,
        ]);
    }

    public function store(Request $request): RedirectResponse
    {
        $validated = $request->validate([
            'device_model_id' => 'required|integer|exists:device_models,id',
            // Versi OTA lengkap seperti yang device terima, mis. "BL-1100-v9.0.1".
            'version'         => ['required', 'string', 'max:100', 'regex:/^[A-Za-z0-9][A-Za-z0-9._-]*$/'],
            'notes'           => 'nullable|string|max:2000',
            'firmware_file'   => 'required|file|max:51200',
        ], [
            'version.regex' => 'Versi hanya boleh berisi huruf, angka, titik, strip dan garis bawah.',
        ]);

        $model   = DeviceModel::findOrFail($validated['device_model_id']);
        $version = $validated['version'];
        $file    = $request->file('firmware_file');

        if (strtolower($file->getClientOriginalExtension()) !== 'bin') {
            return back()->withInput()->withErrors([
                'firmware_file' => 'Firmware OTA harus berupa file .bin.',
            ]);
        }

        // Device menolak GET kalau prefix model di `ver` tidak cocok dengan
        // dirinya, jadi tolak di sini supaya kesalahan ketik tidak baru ketahuan
        // setelah perintah terkirim ke alat di lapangan.
        $prefix = $this->versionPrefix($model);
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
        $isFirstBuild = !ResearchFirmware::where('device_model_id', $model->id)->exists();

        $file->move($directory, $fileName);

        ResearchFirmware::create([
            'device_model_id' => $model->id,
            'version'         => $version,
            'file_name'       => $fileName,
            'file_path'       => self::FIRMWARE_DIR . '/' . $fileName,
            'file_size'       => filesize($targetPath) ?: null,
            'notes'           => $validated['notes'] ?? null,
            'is_active'       => $isFirstBuild,
            'uploaded_by'     => auth()->id(),
        ]);

        return redirect()->route('production.research-firmware.index')
            ->with('success', "Build riset {$version} diunggah.");
    }

    /** Jadikan satu build sebagai build riset aktif untuk modelnya. */
    public function activate(int $id): RedirectResponse
    {
        $build = ResearchFirmware::findOrFail($id);

        DB::transaction(function () use ($build) {
            ResearchFirmware::where('device_model_id', $build->device_model_id)
                ->update(['is_active' => false]);
            $build->update(['is_active' => true]);
        });

        return back()->with('success', "Build riset {$build->version} dijadikan aktif.");
    }

    public function destroy(int $id): RedirectResponse
    {
        $build = ResearchFirmware::findOrFail($id);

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
     * Pindahkan satu logger antara kanal production dan riset, dan (opsional)
     * pin ke build riset tertentu.
     */
    public function updateLoggerChannel(Request $request, int $loggerId): RedirectResponse
    {
        $validated = $request->validate([
            'channel'              => 'required|string|in:' . implode(',', Logger::FIRMWARE_CHANNELS),
            'research_firmware_id' => 'nullable|integer|exists:research_firmwares,id',
        ]);

        $logger  = Logger::findOrFail($loggerId);
        $channel = $validated['channel'];
        $buildId = $channel === Logger::FIRMWARE_CHANNEL_RESEARCH
            ? ($validated['research_firmware_id'] ?? null)
            : null;

        if ($buildId) {
            $build = ResearchFirmware::findOrFail($buildId);
            // Memin unit ke build model lain akan menghasilkan perintah OTA yang
            // pasti ditolak device (validasi prefix model), jadi cegah di sini.
            if ($build->deviceModel?->name !== $logger->model) {
                return back()->withErrors([
                    'research_firmware_id' => "Build {$build->version} bukan untuk model {$logger->model}.",
                ]);
            }
        }

        $from = $logger->firmware_channel ?: Logger::FIRMWARE_CHANNEL_PRODUCTION;

        $logger->update([
            'firmware_channel'     => $channel,
            'research_firmware_id' => $buildId,
        ]);

        // Memindahkan unit lapangan ke firmware yang belum dirilis adalah
        // keputusan yang perlu jejak, bukan sekadar perubahan baris tabel.
        ActivityLog::create([
            'logger_id'  => $logger->id,
            'action'     => 'firmware_channel_changed',
            'status'     => 'success',
            'level'      => $channel === Logger::FIRMWARE_CHANNEL_RESEARCH ? 'warning' : 'info',
            'message'    => "Kanal firmware {$from} → {$channel}"
                . ($buildId ? ' (pin ke build #' . $buildId . ')' : '')
                . ' oleh ' . (auth()->user()?->name ?? 'sistem'),
            'created_at' => now(),
        ]);

        return back()->with('success', "Kanal firmware {$logger->name} diubah ke {$channel}.");
    }

    /**
     * Prefix versi yang device harapkan untuk sebuah model, mis. "BL-1100-v".
     * Nama model di DB sudah memakai format berstrip yang sama dengan protokol.
     */
    private function versionPrefix(DeviceModel $model): string
    {
        return preg_replace('/[^A-Za-z0-9._-]/', '-', $model->name) . '-v';
    }
}
