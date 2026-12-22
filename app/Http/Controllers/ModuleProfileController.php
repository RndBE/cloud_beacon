<?php

namespace App\Http\Controllers;

use App\Models\ModuleProfile;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

/** Edits the name, description and photo of a module card (Models page). */
class ModuleProfileController extends Controller
{
    /** @return array<string, array{name: ?string, description: ?string, image: ?string}> keyed by card key */
    public static function rows(): array
    {
        return ModuleProfile::all()->mapWithKeys(fn (ModuleProfile $p) => [$p->key => [
            'name' => $p->name,
            'description' => $p->description,
            'image' => $p->image ? Storage::disk('public')->url($p->image) : null,
        ]])->all();
    }

    public function update(Request $request): RedirectResponse
    {
        $data = $request->validate([
            'key' => ['required', Rule::in(ModuleProfile::KEYS)],
            'name' => ['required', 'string', 'max:255'],
            'description' => ['nullable', 'string', 'max:1000'],
            'image' => ['nullable', 'image', 'mimes:jpg,jpeg,png,webp', 'max:8192'],
        ]);

        $profile = ModuleProfile::firstOrNew(['key' => $data['key']]);
        $profile->name = $data['name'];
        $profile->description = $data['description'] ?? null;

        if ($file = $request->file('image')) {
            if ($profile->image) {
                Storage::disk('public')->delete($profile->image);
            }
            $profile->image = $file->storeAs(
                'module-cards',
                Str::uuid().'.'.$file->getClientOriginalExtension(),
                'public',
            );
        }
        $profile->save();

        return back()->with('success', "Modul {$profile->name} diperbarui.");
    }
}
