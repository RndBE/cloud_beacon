<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Gambar yang dikirim kamera lewat POST /api/v1/device/image (id_logger + gambar).
 *
 * Terpisah dari security_photos: tabel itu untuk foto MQTT berpotongan dan wajib
 * punya security_device_id, sedangkan di sini kamera hanya menyebut ID logger.
 * Berkasnya di disk privat 'local'; created_at adalah jam gambar diterima server.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('logger_images', function (Blueprint $table) {
            $table->id();
            $table->foreignId('logger_id')->constrained()->cascadeOnDelete();
            $table->string('path');
            $table->unsignedInteger('size');
            $table->timestamps();

            $table->index(['logger_id', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('logger_images');
    }
};
