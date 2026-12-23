<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Pustaka sensor bersama untuk Mode Profile.
 *
 * Sebelumnya tiap mode menyimpan salinan template sensornya sendiri di `definition`, sehingga
 * sensor yang sama (mis. TB-400-04 di ARR dan APMS) harus dibuat berulang. Sekarang sensor dibuat
 * sekali di `mode_sensors`, dan role di tiap mode hanya menunjuk ke `key`-nya
 * (`roles[].sensors`). ModeProfile::toProfileArray() menyusun ulang `templates` dari pustaka,
 * jadi wizard, preview dan apply tidak berubah.
 *
 * `key` adalah identitas di pustaka; `definition.id` tetap id template yang dilihat wizard. Keduanya
 * sama kecuali dua mode memakai id yang sama dengan isi berbeda (TB-400-04 di ARR dan AWR punya
 * nama parameter berbeda): yang kedua dapat key `{id}-{mode}` dan tetap memakai id lamanya, supaya
 * tidak ada konfigurasi yang berubah diam-diam.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('mode_sensors', function (Blueprint $table) {
            $table->id();
            $table->string('key', 100)->unique();
            $table->string('name');
            $table->json('definition');
            $table->timestamps();
        });

        $now = now();
        /** @var array<string, string> key => canonical json */
        $library = [];

        foreach (DB::table('mode_profiles')->orderBy('id')->get() as $row) {
            $definition = json_decode($row->definition, true) ?? [];

            foreach ($definition['roles'] ?? [] as $i => $role) {
                $refs = [];

                foreach ($role['templates'] ?? [] as $template) {
                    $canonical = self::canonical($template);
                    $key = (string) $template['id'];

                    // Same id, different content → keep both, under distinct keys.
                    $candidate = $key;
                    $n = 1;
                    while (isset($library[$candidate]) && $library[$candidate] !== $canonical) {
                        $candidate = $key.'-'.strtolower($row->mode).($n > 1 ? '-'.$n : '');
                        $n++;
                    }

                    if (! isset($library[$candidate])) {
                        $library[$candidate] = $canonical;
                        DB::table('mode_sensors')->insert([
                            'key' => $candidate,
                            'name' => (string) ($template['name'] ?? $key),
                            'definition' => json_encode($template),
                            'created_at' => $now,
                            'updated_at' => $now,
                        ]);
                    }

                    $refs[] = $candidate;
                }

                unset($role['templates']);
                $role['sensors'] = $refs;
                $definition['roles'][$i] = $role;
            }

            DB::table('mode_profiles')->where('id', $row->id)->update([
                'definition' => json_encode($definition),
            ]);
        }
    }

    public function down(): void
    {
        $library = DB::table('mode_sensors')->get()->keyBy('key');

        foreach (DB::table('mode_profiles')->get() as $row) {
            $definition = json_decode($row->definition, true) ?? [];

            foreach ($definition['roles'] ?? [] as $i => $role) {
                $role['templates'] = collect($role['sensors'] ?? [])
                    ->map(fn ($key) => isset($library[$key]) ? json_decode($library[$key]->definition, true) : null)
                    ->filter()
                    ->values()
                    ->all();
                unset($role['sensors']);
                $definition['roles'][$i] = $role;
            }

            DB::table('mode_profiles')->where('id', $row->id)->update([
                'definition' => json_encode($definition),
            ]);
        }

        Schema::dropIfExists('mode_sensors');
    }

    /** Key-order independent form of a template, to tell identical sensors from lookalikes. */
    private static function canonical(array $value): string
    {
        $sort = function (&$v) use (&$sort) {
            if (is_array($v)) {
                if (array_keys($v) !== range(0, count($v) - 1)) {
                    ksort($v);
                }
                array_walk($v, $sort);
            }
        };
        $sort($value);

        return json_encode($value);
    }
};
