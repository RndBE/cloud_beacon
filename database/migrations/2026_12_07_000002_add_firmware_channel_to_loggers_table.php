<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Kanal firmware per logger: dari mana unit ini mengambil OTA.
 *
 * `production` (default) = perilaku lama persis: versi terbaru yang terdaftar
 * di `device_models.firmware_version`. `research` = build riset, dipakai untuk
 * unit meja R&D dan sejumlah kecil unit lapangan yang sedang dititipi build uji.
 *
 * `research_firmware_id` NULL berarti "pakai build riset yang sedang aktif untuk
 * model ini"; diisi berarti unit ini dipin ke satu build tertentu, supaya
 * mengaktifkan build riset baru tidak ikut menyeret unit yang sedang dipakai
 * mengamati bug lama.
 *
 * Semua logger yang sudah ada tetap di `production`, jadi tidak ada perubahan
 * perilaku dan tidak perlu backfill.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('loggers', function (Blueprint $table) {
            $table->string('firmware_channel', 20)->default('production')->after('firmware_version');
            $table->foreignId('research_firmware_id')->nullable()->after('firmware_channel')
                ->constrained('research_firmwares')->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('loggers', function (Blueprint $table) {
            $table->dropConstrainedForeignId('research_firmware_id');
            $table->dropColumn('firmware_channel');
        });
    }
};
