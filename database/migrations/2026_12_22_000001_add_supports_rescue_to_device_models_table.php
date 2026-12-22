<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Tidak semua model punya Firmware Rescue. `supports_rescue` mematikan baris Rescue di kartu
 * model (dan menolak unggahan rescue-nya). Sekaligus menambahkan model BL-1, yang hanya punya
 * Firmware Rilis dan Firmware Riset lewat OTA.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('device_models', function (Blueprint $table) {
            $table->boolean('supports_rescue')->default(true)->after('channel_count');
        });

        if (! DB::table('device_models')->where('name', 'BL-1')->exists()) {
            DB::table('device_models')->insert([
                'name' => 'BL-1',
                'description' => 'Beacon Logger 1 Series',
                'channel_count' => 1,
                'supports_rescue' => false,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }
    }

    public function down(): void
    {
        DB::table('device_models')->where('name', 'BL-1')->whereNull('firmware_version')->delete();

        Schema::table('device_models', function (Blueprint $table) {
            $table->dropColumn('supports_rescue');
        });
    }
};
