<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Nama, deskripsi dan foto kartu modul di halaman Models (Security System, Gate Control Motor).
 * Satu baris per kartu, bukan per papan: Security System adalah satu kartu dengan dua firmware.
 * Kolom yang null berarti "pakai bawaan" dari frontend.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('module_profiles', function (Blueprint $table) {
            $table->id();
            $table->string('key')->unique(); // security-system | gcm
            $table->string('name')->nullable();
            $table->text('description')->nullable();
            $table->string('image')->nullable(); // path di disk public
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('module_profiles');
    }
};
