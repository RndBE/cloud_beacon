<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class LoggerMode extends Model
{
    protected $fillable = [
        'slug',
        'label',
        'group',
        'has_calibration',
        'calibration_fields',
        'description',
    ];

    protected function casts(): array
    {
        return [
            'has_calibration'    => 'boolean',
            'calibration_fields' => 'array',
        ];
    }

    /**
     * Calibration fields with their select options filled in from Mode Profiles.
     *
     * A field may carry `options_from: {mode, role}`; its options are then the sensors ticked for
     * that role, so adding a sensor there shows up in the calibration form without touching this
     * table. A role with no sensors offers none: Mode Profiles is the only source, so the form
     * never lists a sensor the mode profile does not.
     */
    public function resolvedCalibrationFields(): array
    {
        return collect($this->calibration_fields ?? [])->map(function (array $field) {
            $source = $field['options_from'] ?? null;
            if (is_array($source) && isset($source['mode'], $source['role'])) {
                $field['options'] = ModeProfile::sensorOptions($source['mode'], $source['role']);
            }

            return $field;
        })->all();
    }

    /**
     * Loggers currently using this mode.
     */
    public function loggers(): HasMany
    {
        return $this->hasMany(Logger::class, 'logger_mode', 'slug');
    }
}
