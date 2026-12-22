<?php

namespace App\Http\Controllers;

use App\Models\Logger;
use App\Models\Sensor;
use App\Services\IdHasher;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Mirrors a logger's digital outputs (DIGITAL mode 3) into its sensors after the
 * logger acknowledged them: the Digital Output panel sends the full list after a
 * SET or DEL, and after reading SENSORS GET on Sync. Channels left out are removed,
 * so the panel shows the same outputs after a reload.
 */
class DigitalOutputController extends Controller
{
    public function sync(Request $request, string $hash): JsonResponse
    {
        $data = $request->validate([
            'outputs' => ['present', 'array', 'max:8'],
            'outputs.*.ch' => ['required', 'integer', 'between:1,8', 'distinct'],
            'outputs.*.name' => ['required', 'string', 'max:64'],
            'outputs.*.default_state' => ['required', 'integer', 'in:0,1'],
            'outputs.*.failsafe' => ['required', 'integer', 'in:0,1'],
        ]);

        $id = IdHasher::decode($hash);
        abort_unless($id, 404);
        $logger = Logger::query()->visibleTo($request->user())->findOrFail($id);
        abort_unless(Logger::query()->manageableBy($request->user())->whereKey($logger->id)->exists(), 403);

        $outputs = collect($data['outputs'])->keyBy('ch');

        DB::transaction(function () use ($logger, $outputs) {
            $existing = Sensor::where('logger_id', $logger->id)
                ->where('connection_type', 'digital')
                ->where('analog_mode', 3)
                ->get();

            foreach ($existing as $sensor) {
                if (! $outputs->has($sensor->channel)) {
                    $sensor->delete();
                }
            }

            foreach ($outputs as $ch => $out) {
                $sensor = $existing->firstWhere('channel', $ch);
                $fields = [
                    'name' => $out['name'],
                    'default_state' => $out['default_state'],
                    'failsafe' => $out['failsafe'],
                ];
                if ($sensor) {
                    $sensor->update($fields);

                    continue;
                }
                // Same shape SENSORS GET gives a mode-3 output (MqttService::parseSensorsResponse).
                Sensor::create($fields + [
                    'logger_id' => $logger->id,
                    'connection_type' => 'digital',
                    'type' => 'digital',
                    'channel' => $ch,
                    'analog_mode' => 3,
                    'unit' => '-',
                    'value' => 0,
                    'lcd_enabled' => true,
                    'log_enabled' => true,
                    'send_enabled' => true,
                    'status' => 'active',
                ]);
            }
        });

        return response()->json(['success' => true]);
    }
}
