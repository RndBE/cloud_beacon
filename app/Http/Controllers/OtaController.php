<?php

namespace App\Http\Controllers;

use App\Models\ActivityLog;
use App\Models\Logger;
use App\Services\MqttService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * Firmware OTA over MQTT (spec §3.26).
 *
 * Flow:
 *   1. check()   — compare the logger's running firmware (from INFO sync) against the
 *                  latest firmware registered for its hardware model. Also reports whether
 *                  a firmware image is already downloaded and waiting to be installed.
 *   2. stream()  — {"OTA":{"cmd":"GET","ver":..,"file":..}} → device streams
 *                  OTA_DOWNLOAD/OTA_PROGRESS frames, which we relay live to the browser as
 *                  Server-Sent Events over THIS connection (no second poll request — works
 *                  even with a single PHP worker, e.g. `php artisan serve`).
 *   3. install() — {"OTA":{"cmd":"INSTALL"}} once the image is downloaded.
 */
class OtaController extends Controller
{
    private function resolveLogger(string $idLogger): ?Logger
    {
        $query = Logger::query()->manageableBy(auth()->user());
        return $query->where('device_identifier', $idLogger)->first();
    }

    /** Marks that a downloaded image is sitting on the device, ready to INSTALL. */
    private function readyKey(string $idLogger): string
    {
        return "ota_ready:{$idLogger}";
    }

    /** Pull a comparable dotted version out of a label, e.g. "BL1100-v2.0.2" → "2.0.2". */
    private function extractVersion(?string $raw): ?string
    {
        if (!$raw) {
            return null;
        }
        return preg_match('/(\d+(?:\.\d+)+)/', $raw, $m) ? $m[1] : null;
    }

    private function isUpdateAvailable(?string $current, ?string $latest): bool
    {
        $c = $this->extractVersion($current);
        $l = $this->extractVersion($latest);
        if (!$l) {
            return false; // no known latest → nothing to offer
        }
        if (!$c) {
            return true;  // unknown current → allow update
        }
        return version_compare($c, $l, '<');
    }

    /** True when two firmware labels resolve to different versions (used for staged vs running). */
    private function versionsDiffer(?string $a, ?string $b): bool
    {
        $va = $this->extractVersion($a);
        $vb = $this->extractVersion($b);
        if (!$va || !$vb) {
            return trim((string) $a) !== trim((string) $b); // can't parse → raw compare
        }
        return version_compare($va, $vb, '!=');
    }

    /**
     * Apakah `ver`/`file` yang diminta browser memang firmware yang boleh dipasang
     * ke logger ini menurut kanalnya.
     *
     * Sebelumnya stream() memakai `ver` dan `file` dari request apa adanya, tanpa
     * dicocokkan ke DB sama sekali — artinya siapa pun yang bisa membuka satu
     * logger bisa menyusun URL sendiri dan menyuruh alat mengunduh file .bin lain
     * di folder firmware, termasuk build riset. Dengan adanya kanal riset, celah
     * itu harus ditutup: target satu-satunya datang dari Logger::otaTarget().
     */
    private function isAllowedTarget(Logger $logger, string $ver, string $file): bool
    {
        $target = $logger->otaTarget();
        if (!$target) {
            return false;
        }

        return hash_equals((string) $target['version'], $ver)
            && hash_equals((string) $target['file'], $file);
    }

    /**
     * Compare the logger's running firmware against the latest registered for its model.
     */
    public function check(Request $request): JsonResponse
    {
        $request->validate(['id_logger' => 'required|string']);

        $idLogger = $request->input('id_logger');
        $logger   = $this->resolveLogger($idLogger);
        if (!$logger) {
            return response()->json(['success' => false, 'message' => 'Logger not found'], 404);
        }

        $model   = $logger->deviceModel;
        $current = $logger->firmware_version;       // running firmware (from INFO sync)

        // Target firmware menurut KANAL logger ini: rilis production, atau build
        // riset (yang dipin ke unit ini, atau build riset aktif untuk modelnya).
        // Logger::otaTarget() adalah satu-satunya penentu, jadi check, download
        // dan install tidak mungkin menunjuk versi yang berbeda.
        $target    = $logger->otaTarget();
        $isResearch = $logger->onResearchFirmware();
        $fileName  = $target['file'] ?? null;
        $ver       = $target['version'] ?? null;
        $dbLatest  = $isResearch ? $ver : $model?->firmware_version;

        // Ask the device whether a firmware image is staged & ready (only worth it when online).
        $check       = $logger->status === 'online' ? (new MqttService())->sendOtaCheck($idLogger) : null;
        $checkStatus = $check['status'] ?? null;
        $stagedVer   = $check['ver'] ?? null;

        // Derive a single UI state from the device's OTA CHECK + version comparison.
        if ($checkStatus === 'READY') {
            // A firmware image is downloaded on the device. Install when it differs from running.
            $state = $this->versionsDiffer($current, $stagedVer) ? 'install' : 'uptodate';
        } elseif ($checkStatus === 'EMPTY') {
            // Nothing staged. Offer an update when the DB has a newer firmware than what runs.
            // Di kanal riset perbandingan "lebih baru" tidak berlaku: build riset
            // bisa bernomor lebih rendah dari rilis production yang sedang jalan,
            // dan kembali ke production dari build riset juga berarti turun versi.
            // Yang relevan adalah "berbeda dari yang jalan", bukan "lebih tinggi".
            $state = ($isResearch ? $this->versionsDiffer($current, $dbLatest) : $this->isUpdateAvailable($current, $dbLatest))
                ? 'update'
                : 'uptodate';
        } elseif ($checkStatus === 'BUSY') {
            $state = 'busy';
        } else {
            // Offline / ERR / no response → fall back to the cached download flag + DB compare.
            $ready = Cache::get($this->readyKey($idLogger));
            if (is_array($ready)) {
                $state = 'install';
                $stagedVer = $stagedVer ?: ($ready['ver'] ?? null);
            } elseif ($isResearch ? $this->versionsDiffer($current, $dbLatest) : $this->isUpdateAvailable($current, $dbLatest)) {
                $state = 'update';
            } else {
                $state = 'uptodate';
            }
        }

        // Keep the cached "ready" flag consistent with reality so stale Install states don't linger.
        if ($state !== 'install') {
            Cache::forget($this->readyKey($idLogger));
        }

        return response()->json([
            'success'         => true,
            'state'           => $state,            // install | update | uptodate | busy
            'checkStatus'     => $checkStatus,      // READY | EMPTY | BUSY | ERR | null
            'currentVersion'  => $current,
            'latestVersion'   => $dbLatest,
            'stagedVersion'   => $stagedVer,        // the downloaded firmware version (state=install)
            'model'           => $model?->name,
            'ver'             => $ver,
            'file'            => $fileName,
            'fileSize'        => $isResearch ? null : $model?->firmware_file_size,
            'uploadedAt'      => $isResearch ? null : $model?->firmware_uploaded_at?->toISOString(),
            // Kanal firmware unit ini, supaya UI bisa menandai unit yang sedang
            // memakai build riset alih-alih diam-diam terlihat seperti production.
            'channel'         => $target['channel'] ?? $logger->firmware_channel,
            'channelSource'   => $target['source'] ?? null,
            'researchNotes'   => $target['notes'] ?? null,
            // Backward-compatible flags.
            'updateAvailable' => $state === 'update',
            'downloaded'      => $state === 'install',
        ]);
    }

    /**
     * Trigger the download on the device and relay progress live as Server-Sent Events.
     * Uses GET so the browser can consume it with EventSource (auth via session cookie).
     */
    public function stream(Request $request): StreamedResponse
    {
        $request->validate([
            'id_logger' => 'required|string',
            'ver'       => 'required|string',
            'file'      => 'required|string',
        ]);

        $idLogger = $request->input('id_logger');
        $ver      = $request->input('ver');
        $file     = $request->input('file');

        $callback = function () use ($idLogger, $ver, $file) {
            @set_time_limit(0);
            // Drop any framework output buffering so each event flushes immediately.
            while (ob_get_level() > 0) {
                @ob_end_flush();
            }

            $emit = function (string $event, array $data) {
                echo "event: {$event}\n";
                echo 'data: ' . json_encode($data) . "\n\n";
                if (ob_get_level() > 0) {
                    @ob_flush();
                }
                flush();
            };

            $logger = $this->resolveLogger($idLogger);
            if (!$logger) {
                $emit('failed', ['message' => 'Logger not found']);
                return;
            }

            if (!$this->isAllowedTarget($logger, $ver, $file)) {
                $emit('failed', ['message' => 'Firmware ini bukan target yang terdaftar untuk logger tersebut.']);
                return;
            }

            $emit('progress', ['percent' => 0, 'message' => 'Memulai unduhan...']);

            $mqtt   = new MqttService();
            $result = $mqtt->sendProtocolCommand(
                $idLogger,
                ['OTA' => ['cmd' => 'GET', 'ver' => $ver, 'file' => $file]],
                'OTA',
                330,
                function (array $frame) use ($emit) {
                    if (array_key_exists('OTA_PROGRESS', $frame)) {
                        $pct = (int) preg_replace('/[^0-9]/', '', (string) $frame['OTA_PROGRESS']);
                        $pct = max(0, min(100, $pct));
                        $emit('progress', ['percent' => $pct, 'message' => "Mengunduh {$pct}%"]);
                    } elseif (array_key_exists('OTA_DOWNLOAD', $frame)) {
                        $v = strtoupper(trim((string) $frame['OTA_DOWNLOAD']));
                        if ($v === 'BEGIN') {
                            $emit('progress', ['percent' => 0, 'message' => 'Mengunduh firmware...']);
                        } elseif ($v === 'END') {
                            $emit('progress', ['percent' => 100, 'message' => 'Memverifikasi...']);
                        }
                    }
                },
            );

            if ($result['success']) {
                // Persist "ready to install" so the UI stays on Install after the popup is
                // closed or the page is reloaded — cleared once install() runs.
                Cache::put($this->readyKey($idLogger), ['ver' => $ver, 'file' => $file], 3600);
                $emit('done', ['percent' => 100, 'message' => 'Unduhan selesai']);
            } else {
                $emit('failed', ['message' => $result['message'] ?? 'Gagal mengunduh firmware']);
            }

            ActivityLog::create([
                'logger_id'  => $logger->id,
                'action'     => 'ota_download',
                'status'     => $result['success'] ? 'success' : 'failed',
                'level'      => $result['success'] ? 'info' : 'warning',
                'message'    => 'OTA download ' . $ver . ': ' . ($result['message'] ?? ''),
                'created_at' => now(),
            ]);
        };

        return response()->stream($callback, 200, [
            'Content-Type'      => 'text/event-stream',
            'Cache-Control'     => 'no-cache',
            'Connection'        => 'keep-alive',
            'X-Accel-Buffering' => 'no', // disable nginx proxy buffering
        ]);
    }

    /**
     * Apply the downloaded firmware: {"OTA":{"cmd":"INSTALL"}} — device reboots into it.
     */
    public function install(Request $request): JsonResponse
    {
        $request->validate(['id_logger' => 'required|string']);

        $idLogger = $request->input('id_logger');
        $logger   = $this->resolveLogger($idLogger);
        if (!$logger) {
            return response()->json(['success' => false, 'message' => 'Logger not found'], 404);
        }

        $mqtt   = new MqttService();
        $result = $mqtt->sendProtocolCommand($idLogger, ['OTA' => ['cmd' => 'INSTALL']], 'OTA', 120);

        ActivityLog::create([
            'logger_id'  => $logger->id,
            'action'     => 'ota_install',
            'status'     => $result['success'] ? 'success' : 'failed',
            'level'      => $result['success'] ? 'info' : 'warning',
            'message'    => 'OTA install: ' . ($result['message'] ?? ''),
            'created_at' => now(),
        ]);

        if ($result['success']) {
            Cache::forget($this->readyKey($idLogger));
        }

        return response()->json($result);
    }

    /**
     * Apply the downloaded firmware and stream the install lifecycle as Server-Sent Events:
     * {"OTA":{"cmd":"INSTALL"}} → {"OTA_INSTALL":{"status":"PROCESS"}} (reboot) → {"STATUS":1}
     * (back online). The browser flips "Menginstall…" to "OK" the moment the `online` event
     * arrives. GET so it can be consumed with EventSource (auth via session cookie).
     */
    public function installStream(Request $request): StreamedResponse
    {
        $request->validate([
            'id_logger' => 'required|string',
            'ver'       => 'nullable|string', // staged firmware version (from OTA CHECK READY)
        ]);

        $idLogger  = $request->input('id_logger');
        $stagedVer = $request->input('ver');

        $callback = function () use ($idLogger, $stagedVer) {
            @set_time_limit(0);
            while (ob_get_level() > 0) {
                @ob_end_flush();
            }

            $emit = function (string $event, array $data) {
                echo "event: {$event}\n";
                echo 'data: ' . json_encode($data) . "\n\n";
                if (ob_get_level() > 0) {
                    @ob_flush();
                }
                flush();
            };

            $logger = $this->resolveLogger($idLogger);
            if (!$logger) {
                $emit('failed', ['message' => 'Logger not found']);
                return;
            }

            // Versi sebelum install: pembanding untuk mendeteksi rescue.
            $versionBefore = $logger->firmware_version;

            $emit('installing', ['message' => 'Mengirim perintah install...']);

            $mqtt   = new MqttService();
            $result = $mqtt->sendOtaInstallAwaitOnline($idLogger, function (string $event) use ($emit) {
                if ($event === 'process') {
                    // Install accepted — device is rebooting into the new firmware.
                    $emit('installing', ['message' => 'Perangkat akan reboot dengan firmware baru...']);
                }
            }, 240);

            if ($result['success']) {
                Cache::forget($this->readyKey($idLogger));

                if (!empty($result['online'])) {
                    // STATUS=1 hanya berarti "logger menyala lagi", BUKAN "firmware baru
                    // jalan": kalau install terganggu dan bootloader memulihkan firmware
                    // lama (rescue), logger tetap mengirim STATUS=1. Jadi tanyakan INFO
                    // dan bandingkan versi yang benar-benar berjalan dengan targetnya.
                    $target   = $logger->otaTarget();
                    $targetV  = $target['version'] ?? ($stagedVer ?: $logger->deviceModel?->firmware_version);
                    $running  = $this->readRunningVersion($idLogger, $emit);

                    $logger->forceFill([
                        'status'            => 'online',
                        'last_seen_at'      => now(),
                        'last_connected_at' => now(),
                    ] + ($running ? ['firmware_version' => $running] : []))->save();

                    if ($running === null) {
                        $verdict = 'unverified';
                        $message = 'Perangkat online, tetapi versi firmware belum bisa dibaca (INFO tidak menjawab). Cek ulang nanti.';
                        $emit('online', ['message' => $message, 'verified' => false]);
                    } elseif (!$targetV || self::sameVersion($running, $targetV)) {
                        $verdict = 'verified';
                        $message = "Terverifikasi: firmware {$running} berjalan";
                        $emit('online', ['message' => 'Perangkat kembali online dengan firmware baru', 'version' => $running, 'verified' => true]);
                    } elseif ($versionBefore && self::sameVersion($running, $versionBefore)) {
                        $verdict = 'rolled_back';
                        $message = "Logger kembali ke firmware lama {$running}, bukan {$targetV}. Kemungkinan install terganggu dan rescue aktif.";
                        $emit('failed', ['message' => $message, 'verified' => false, 'running' => $running]);
                    } else {
                        $verdict = 'mismatch';
                        $message = "Firmware yang berjalan {$running}, bukan target {$targetV}.";
                        $emit('failed', ['message' => $message, 'verified' => false, 'running' => $running]);
                    }
                    $result['message'] = $message;
                    $result['success'] = in_array($verdict, ['verified', 'unverified'], true);
                } else {
                    // Triggered but not yet confirmed online (still rebooting / soft timeout).
                    $emit('rebooting', ['message' => $result['message'] ?? 'Perangkat sedang reboot...']);
                }
            } else {
                $emit('failed', ['message' => $result['message'] ?? 'Gagal install firmware']);
            }

            ActivityLog::create([
                'logger_id'  => $logger->id,
                'action'     => 'ota_install',
                'status'     => $result['success'] ? 'success' : 'failed',
                'level'      => $result['success'] ? 'info' : 'warning',
                'message'    => 'OTA install: ' . ($result['message'] ?? ''),
                'created_at' => now(),
            ]);
        };

        return response()->stream($callback, 200, [
            'Content-Type'      => 'text/event-stream',
            'Cache-Control'     => 'no-cache',
            'Connection'        => 'keep-alive',
            'X-Accel-Buffering' => 'no', // disable nginx proxy buffering
        ]);
    }

    /**
     * Baca versi firmware yang benar-benar berjalan lewat INFO. Logger baru
     * saja reboot sehingga jawaban pertama bisa terlambat; coba beberapa kali
     * dengan batas waktu pendek.
     */
    private function readRunningVersion(string $idLogger, callable $emit): ?string
    {
        $mqtt = new MqttService();
        for ($attempt = 1; $attempt <= 3; $attempt++) {
            $emit('installing', ['message' => "Memverifikasi versi firmware (percobaan {$attempt}/3)..."]);
            $info = $mqtt->requestInfo($idLogger, 10);
            if (is_array($info)) {
                $version = MqttService::parseInfoResponse($info)['firmware_version'] ?? null;
                if (is_string($version) && trim($version) !== '') {
                    return trim($version);
                }
            }
        }

        return null;
    }

    /**
     * Bandingkan dua versi tanpa peduli strip/huruf besar: INFO melaporkan
     * "BL110-v2.0.0" sedangkan target OTA berbentuk "BL-110-v2.0.0".
     */
    private static function sameVersion(string $a, string $b): bool
    {
        $norm = fn (string $v) => strtolower(preg_replace('/[\s_-]+/', '', $v));

        return $norm($a) === $norm($b);
    }
}
