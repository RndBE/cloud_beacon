<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * Satu build firmware riset untuk sebuah model logger.
 *
 * Berbeda dari firmware production (satu slot terbaru di `device_models`),
 * build riset disimpan sebagai banyak baris supaya bisa dipasang berdampingan
 * dan di-rollback. File .bin-nya tetap tinggal di `public/firmware/models/`
 * karena URL unduhan di-hardcode di firmware device — lihat migrasi
 * create_research_firmwares_table untuk alasan lengkapnya.
 */
class ResearchFirmware extends Model
{
    // Laravel menganggap "firmware" uncountable, jadi tanpa baris ini Eloquent
    // mencari tabel `research_firmware` (tunggal) sementara migrasinya membuat
    // `research_firmwares`. Sama persis dengan ModuleFirmware.
    protected $table = 'research_firmwares';

    protected $fillable = [
        'device_model_id',
        'version',
        'kind',
        'sha256',
        'known_good',
        'file_name',
        'file_path',
        'file_size',
        'notes',
        'is_active',
        'uploaded_by',
    ];

    protected function casts(): array
    {
        return [
            'is_active'  => 'boolean',
            'known_good' => 'boolean',
        ];
    }

    public const KIND_RISET  = 'riset';
    public const KIND_RESCUE = 'rescue';

    public function isRescue(): bool
    {
        return $this->kind === self::KIND_RESCUE;
    }

    public function deviceModel(): BelongsTo
    {
        return $this->belongsTo(DeviceModel::class);
    }

    public function uploader(): BelongsTo
    {
        return $this->belongsTo(User::class, 'uploaded_by');
    }

    /** Logger yang dipin ke build ini (bukan sekadar "build riset aktif"). */
    public function loggers(): HasMany
    {
        return $this->hasMany(Logger::class, 'research_firmware_id');
    }

    /**
     * Nama file yang device harapkan: `ver + ".bin"`, plain filename.
     * Dipakai saat menyusun {"OTA":{"cmd":"GET","ver":..,"file":..}}.
     */
    public function otaFileName(): string
    {
        return $this->version . '.bin';
    }
}
