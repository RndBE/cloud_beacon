<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

// APMS calibration gains two more sensor sources after soil moisture: temperature and EC.
return new class extends Migration
{
    private const ADDED = [
        ['key' => 'temp_source', 'label' => 'Sumber Data Temperature', 'unit' => '', 'type' => 'sensor-source'],
        ['key' => 'ec_source', 'label' => 'Sumber Data EC', 'unit' => '', 'type' => 'sensor-source'],
    ];

    public function up(): void
    {
        $fields = $this->fields();
        if ($fields === null) {
            return;
        }

        $keys = array_column($fields, 'key');
        foreach (self::ADDED as $field) {
            if (! in_array($field['key'], $keys, true)) {
                $fields[] = $field;
            }
        }

        $this->save($fields);
    }

    public function down(): void
    {
        $fields = $this->fields();
        if ($fields === null) {
            return;
        }

        $drop = array_column(self::ADDED, 'key');
        $this->save(array_values(array_filter(
            $fields,
            fn (array $field) => ! in_array($field['key'], $drop, true),
        )));
    }

    private function fields(): ?array
    {
        $raw = DB::table('logger_modes')->where('slug', 'APMS')->value('calibration_fields');
        $fields = is_string($raw) ? json_decode($raw, true) : null;

        return is_array($fields) ? $fields : null;
    }

    private function save(array $fields): void
    {
        DB::table('logger_modes')->where('slug', 'APMS')->update([
            'calibration_fields' => json_encode($fields),
            'updated_at' => now(),
        ]);
    }
};
