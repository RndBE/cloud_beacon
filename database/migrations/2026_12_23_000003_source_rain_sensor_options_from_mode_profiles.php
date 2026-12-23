<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

// The rain-sensor selects in APMS and ARR calibration take their options from the sensors ticked
// for that mode's "rainfall" role in Mode Profiles, and nowhere else.
return new class extends Migration
{
    private const TARGETS = [
        'APMS' => ['field' => 'arr_sensor', 'role' => 'rainfall'],
        'ARR' => ['field' => 'sensor', 'role' => 'rainfall'],
    ];

    public function up(): void
    {
        foreach (self::TARGETS as $slug => $target) {
            $this->update($slug, $target['field'], [
                'mode' => $slug,
                'role' => $target['role'],
            ]);
        }
    }

    public function down(): void
    {
        foreach (self::TARGETS as $slug => $target) {
            $this->update($slug, $target['field'], null);
        }
    }

    private function update(string $slug, string $key, ?array $source): void
    {
        $raw = DB::table('logger_modes')->where('slug', $slug)->value('calibration_fields');
        $fields = is_string($raw) ? json_decode($raw, true) : null;
        if (! is_array($fields)) {
            return;
        }

        foreach ($fields as &$field) {
            if (($field['key'] ?? null) !== $key) {
                continue;
            }
            if ($source === null) {
                unset($field['options_from']);
            } else {
                $field['options_from'] = $source;
            }
        }
        unset($field);

        DB::table('logger_modes')->where('slug', $slug)->update([
            'calibration_fields' => json_encode($fields),
            'updated_at' => now(),
        ]);
    }
};
