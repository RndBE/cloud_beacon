<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Default state saat boot dan failsafe untuk digital output (DIGITAL mode 3,
 * s = [name, default_state, failsafe]). Sebelumnya hanya nama yang tersimpan,
 * jadi panel Digital Output kembali ke OFF / Keep last state setiap dimuat ulang.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('sensors', function (Blueprint $table) {
            $table->unsignedTinyInteger('default_state')->nullable()->after('analog_mode'); // 0 OFF, 1 ON
            $table->unsignedTinyInteger('failsafe')->nullable()->after('default_state'); // 0 keep last, 1 force OFF
        });
    }

    public function down(): void
    {
        Schema::table('sensors', function (Blueprint $table) {
            $table->dropColumn(['default_state', 'failsafe']);
        });
    }
};
