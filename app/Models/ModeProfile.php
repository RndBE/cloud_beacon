<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * A mode profile: the sensors, slaves and parameters the Mode Profile Wizard writes to a logger
 * when an operator picks a mode.
 *
 * `mode`, `label` and `enabled` are columns so the Production list page can sort and filter without
 * unpacking JSON; the rest of the tree lives in `definition`. The columns are authoritative for
 * those three fields — toProfileArray() overlays them onto the definition so the two can never
 * disagree, whichever one an edit happened to touch.
 */
class ModeProfile extends Model
{
    protected $fillable = [
        'mode',
        'label',
        'enabled',
        'definition',
    ];

    protected function casts(): array
    {
        return [
            'enabled' => 'boolean',
            'definition' => 'array',
        ];
    }

    /**
     * The profile in the exact shape ModeProfileCatalog consumers expect.
     */
    public function toProfileArray(): array
    {
        $definition = $this->definition ?? [];
        $definition['roles'] = $this->resolveRoles($definition['roles'] ?? null);

        return array_merge($definition, [
            'mode' => $this->mode,
            'label' => $this->label,
            'enabled' => $this->enabled,
        ]);
    }

    /**
     * A role names its sensors by library key (`sensors`); the wizard and the preview/apply services
     * read `templates`, so the references are expanded here and `sensors` is dropped. A role that
     * still carries inline `templates` (an older row) is returned untouched.
     */
    /**
     * Sensor names a mode offers in one role, as select options: what the operator ticked for that
     * role in Mode Profiles. Empty when the mode, the role or its sensors do not exist.
     *
     * @return list<array{value: string, label: string}>
     */
    public static function sensorOptions(string $mode, string $role): array
    {
        $profile = static::query()->where('mode', strtoupper($mode))->first();
        $entry = collect($profile?->definition['roles'] ?? [])->firstWhere('role', $role);
        if (! is_array($entry)) {
            return [];
        }

        $names = [];
        if (! empty($entry['sensors'])) {
            $library = ModeSensor::query()->whereIn('key', $entry['sensors'])->get()->keyBy('key');
            foreach ($entry['sensors'] as $key) {
                $names[] = $library[$key]->name ?? null;
            }
        }
        foreach ($entry['templates'] ?? [] as $template) {
            $names[] = $template['name'] ?? null;
        }

        return collect($names)->filter()->unique()->values()
            ->map(fn (string $name) => ['value' => $name, 'label' => $name])
            ->all();
    }

    private function resolveRoles(?array $roles): ?array
    {
        if ($roles === null) {
            return null;
        }

        $keys = collect($roles)->flatMap(fn ($role) => $role['sensors'] ?? [])->unique()->values()->all();
        $library = $keys === []
            ? collect()
            : ModeSensor::whereIn('key', $keys)->get()->keyBy('key');

        return array_map(function (array $role) use ($library) {
            if (! array_key_exists('sensors', $role)) {
                return $role;
            }

            $templates = [];
            foreach ($role['sensors'] as $key) {
                if (isset($library[$key])) {
                    $templates[] = $library[$key]->definition;
                }
            }
            unset($role['sensors']);
            $role['templates'] = $templates;

            return $role;
        }, $roles);
    }
}
