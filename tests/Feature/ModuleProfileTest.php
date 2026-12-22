<?php

use App\Models\ModuleProfile;
use App\Models\Permission;
use App\Models\Role;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Inertia\Testing\AssertableInertia as Assert;

function moduleProfileUser(array $permissions): User
{
    $user = User::factory()->create();
    $role = Role::create(['name' => 'mp-'.str()->random(8), 'display_name' => 'Test']);
    $role->permissions()->sync(collect($permissions)->map(
        fn (string $name) => Permission::firstOrCreate(['name' => $name], ['display_name' => $name, 'group' => 'T'])->id,
    ));
    $user->roles()->sync([$role->id]);

    return $user;
}

it('edits the name, description and photo of a module card', function () {
    Storage::fake('public');
    $user = moduleProfileUser(['production.view', 'production.create']);

    $this->actingAs($user)
        ->post(route('production.module-profile.update'), [
            'key' => 'gcm',
            'name' => 'Gate Control Motor v2',
            'description' => 'Pengendali motor pintu air.',
            'image' => UploadedFile::fake()->image('gcm.png'),
        ])
        ->assertSessionHasNoErrors()
        ->assertSessionHas('success');

    $profile = ModuleProfile::where('key', 'gcm')->firstOrFail();
    expect($profile->name)->toBe('Gate Control Motor v2');
    Storage::disk('public')->assertExists($profile->image);

    $this->get(route('production.models.index'))
        ->assertInertia(fn (Assert $page) => $page
            ->where('moduleProfiles.gcm.name', 'Gate Control Motor v2')
            ->where('moduleProfiles.gcm.description', 'Pengendali motor pintu air.')
            ->whereNot('moduleProfiles.gcm.image', null));
});

it('replaces the old photo and refuses an unknown card', function () {
    Storage::fake('public');
    $user = moduleProfileUser(['production.view', 'production.create']);
    $this->actingAs($user);

    $this->post(route('production.module-profile.update'), [
        'key' => 'gcm', 'name' => 'GCM', 'image' => UploadedFile::fake()->image('a.png'),
    ]);
    $first = ModuleProfile::where('key', 'gcm')->value('image');
    $this->post(route('production.module-profile.update'), [
        'key' => 'gcm', 'name' => 'GCM', 'image' => UploadedFile::fake()->image('b.png'),
    ]);

    Storage::disk('public')->assertMissing($first);
    $this->post(route('production.module-profile.update'), ['key' => 'nope', 'name' => 'X'])
        ->assertSessionHasErrors('key');
});

it('needs the production create permission', function () {
    $user = moduleProfileUser(['production.view']);

    $this->actingAs($user)
        ->post(route('production.module-profile.update'), ['key' => 'gcm', 'name' => 'X'])
        ->assertForbidden();
});
