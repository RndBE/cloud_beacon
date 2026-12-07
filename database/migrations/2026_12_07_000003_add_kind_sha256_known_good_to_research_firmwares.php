<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Ruang rescue di halaman Firmware Riset.
 *
 * `kind`: `riset` (default, perilaku lama) atau `rescue` — image jaring
 * pengaman yang tidak pernah jadi build aktif dan hanya dipasang sengaja.
 * `sha256`: protokol OTA hanya mengecek Content-Length, jadi hash ini satu-satunya
 * bukti isi file benar. `known_good`: ditandai tim R&D setelah build lolos uji.
 *
 * Tabel ini kecil; ALTER TABLE-nya tidak menyentuh tabel data logger.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('research_firmwares', function (Blueprint $table) {
            $table->string('kind', 10)->default('riset')->after('version');
            $table->char('sha256', 64)->nullable()->after('file_size');
            $table->boolean('known_good')->default(false)->after('is_active');
        });

        // Isi hash untuk build yang sudah terunggah sebelum kolom ini ada.
        foreach (DB::table('research_firmwares')->get(['id', 'file_path']) as $row) {
            $path = public_path($row->file_path);
            if (is_file($path)) {
                DB::table('research_firmwares')->where('id', $row->id)
                    ->update(['sha256' => hash_file('sha256', $path)]);
            }
        }
    }

    public function down(): void
    {
        Schema::table('research_firmwares', function (Blueprint $table) {
            $table->dropColumn(['kind', 'sha256', 'known_good']);
        });
    }
};
