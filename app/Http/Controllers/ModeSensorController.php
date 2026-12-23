<?php

namespace App\Http\Controllers;

use App\Models\ModeSensor;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * The shared sensor library behind Mode Profiles: a sensor is defined once here, and any mode's
 * role picks it from the list (see ModeProfileAdminController).
 */
class ModeSensorController extends Controller
{
    public function store(Request $request): RedirectResponse
    {
        $validated = $request->validate(array_merge(ModeProfileAdminController::templateRules(), [
            // The library key doubles as the template id, so one rule covers both.
            'id' => ['required', 'string', 'max:100', 'regex:/^[a-z0-9][a-z0-9-]*$/', Rule::unique('mode_sensors', 'key')],
        ]));

        ModeSensor::create([
            'key' => $validated['id'],
            'name' => $validated['name'],
            'definition' => $validated,
        ]);

        return back()->with('success', "Sensor {$validated['name']} ditambahkan ke pustaka.");
    }

    public function update(Request $request, string $key): RedirectResponse
    {
        $sensor = ModeSensor::where('key', $key)->firstOrFail();
        $validated = $request->validate(ModeProfileAdminController::templateRules());

        $sensor->update([
            'name' => $validated['name'],
            'definition' => $validated,
        ]);

        return back()->with('success', "Sensor {$validated['name']} diperbarui. Perubahan berlaku di semua mode yang memakainya.");
    }

    public function destroy(string $key): RedirectResponse
    {
        $sensor = ModeSensor::where('key', $key)->firstOrFail();
        $modes = $sensor->usedByModes();

        if ($modes !== []) {
            return back()->with('error', "Sensor {$sensor->name} masih dipakai mode ".implode(', ', $modes).'. Lepas dulu dari mode tersebut.');
        }

        $sensor->delete();

        return back()->with('success', "Sensor {$sensor->name} dihapus dari pustaka.");
    }
}
