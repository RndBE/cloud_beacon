<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * One sensor template in the shared Mode Profile library. A mode's role points at it by `key`
 * (roles[].sensors); the template itself, in the shape the wizard reads, is `definition`.
 */
class ModeSensor extends Model
{
    protected $fillable = ['key', 'name', 'definition'];

    protected function casts(): array
    {
        return ['definition' => 'array'];
    }

    /** Modes whose roles use this sensor. */
    public function usedByModes(): array
    {
        return ModeProfile::all()
            ->filter(fn (ModeProfile $profile) => collect($profile->definition['roles'] ?? [])
                ->contains(fn ($role) => in_array($this->key, $role['sensors'] ?? [], true)))
            ->pluck('mode')
            ->values()
            ->all();
    }
}
