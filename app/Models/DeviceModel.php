<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

class DeviceModel extends Model
{
    protected $fillable = [
        'name',
        'description',
        'channel_count',
        'supports_rescue',
        'image',
        'firmware_version',
        'firmware_file_path',
        'firmware_file_name',
        'firmware_file_size',
        'firmware_uploaded_at',
    ];

    protected function casts(): array
    {
        return [
            'firmware_uploaded_at' => 'datetime',
            'supports_rescue' => 'boolean',
        ];
    }

    public function firmwareLogs(): HasMany
    {
        return $this->hasMany(DeviceModelFirmwareLog::class);
    }

    /** Build firmware riset untuk model ini (production tetap di kolom firmware_* di atas). */
    public function researchFirmwares(): HasMany
    {
        return $this->hasMany(ResearchFirmware::class);
    }

    /** Build riset yang ditawarkan ke logger berkanal riset yang tidak dipin ke build tertentu. */
    public function activeResearchFirmware(): HasOne
    {
        return $this->hasOne(ResearchFirmware::class)->where('is_active', true)->where('kind', 'riset');
    }
}
