<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Firmware riset: build percobaan yang dipakai R&D sebelum sebuah versi naik
 * jadi rilis production.
 *
 * Kenapa tabel sendiri, bukan kolom tambahan di `device_models`:
 * production cukup menyimpan SATU versi terbaru per model (kolom
 * `firmware_*` di device_models), tapi riset justru butuh banyak build hidup
 * berdampingan — tim menguji v9.0.3 di satu unit meja sambil v9.0.1 masih
 * terpasang di unit lain, lalu rollback ke build sebelumnya kalau gagal.
 * Satu slot tidak cukup untuk itu, jadi tiap build riset adalah satu baris.
 *
 * Catatan penting soal lokasi file (protokol logger §3.26): URL unduhan
 * di-hardcode di firmware device ke `http://be-stesy.cloud/firmware/models/{file}`,
 * dan `file` wajib plain filename (tanpa path separator) yang sama persis dengan
 * `ver + ".bin"`. Jadi build riset TIDAK bisa ditaruh di folder terpisah — file
 * fisiknya tetap di `public/firmware/models/`, dan yang memisahkan riset dari
 * production hanyalah nomor versinya. `version` di sini unik per model supaya
 * dua build riset tidak saling menimpa file.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('research_firmwares', function (Blueprint $table) {
            $table->id();
            $table->foreignId('device_model_id')->constrained()->cascadeOnDelete();

            // Versi OTA lengkap seperti yang dikirim ke device, mis. "BL-1100-v9.0.1".
            // Device memvalidasi prefix modelnya, jadi string ini disimpan apa adanya.
            $table->string('version', 100);

            // Nama file selalu version + ".bin"; path relatif ke public/.
            $table->string('file_name');
            $table->string('file_path');
            $table->unsignedBigInteger('file_size')->nullable();

            // Catatan bebas: apa yang diubah di build ini, isu yang sedang diuji, dll.
            $table->text('notes')->nullable();

            // Build riset yang ditawarkan secara default ke logger berkanal riset
            // yang tidak dipin ke build tertentu. Satu per model.
            $table->boolean('is_active')->default(false);

            $table->foreignId('uploaded_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->unique(['device_model_id', 'version']);
            $table->index(['device_model_id', 'is_active']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('research_firmwares');
    }
};
