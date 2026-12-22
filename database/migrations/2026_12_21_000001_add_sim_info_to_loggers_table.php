<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Stores the latest SIM GET reading of a cellular logger (BL11): modem status, APN, network mode,
 * access technology (rat), CSQ and registration state, captured during an INFO sync. INFO itself
 * leaves the whole network block empty on BL11, so this is what the Network Configuration card
 * shows for those boards.
 */
return new class extends Migration {
    public function up(): void
    {
        if (! Schema::hasColumn('loggers', 'sim_info')) {
            Schema::table('loggers', function (Blueprint $table) {
                $table->json('sim_info')->nullable()->after('power_read_at');
                $table->timestamp('sim_read_at')->nullable()->after('sim_info');
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('loggers', 'sim_info')) {
            Schema::table('loggers', function (Blueprint $table) {
                $table->dropColumn(['sim_info', 'sim_read_at']);
            });
        }
    }
};
