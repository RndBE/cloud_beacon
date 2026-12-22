<?php

use App\Models\DeviceModel;
use App\Models\Permission;
use App\Models\ResearchFirmware;
use App\Models\Role;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Inertia\Testing\AssertableInertia as Assert;

/*
 * Firmware Riset dan Firmware Rescue dikelola dari kartu model di halaman Models
 * (tidak ada halaman tersendiri) dan hanya untuk superadmin.
 */

function researchUser(string $roleName, array $permissions = []): User
{
    $user = User::factory()->create();
    $role = Role::create(['name' => $roleName, 'display_name' => $roleName]);
    $role->permissions()->sync(collect($permissions)->map(
        fn (string $name) => Permission::firstOrCreate(['name' => $name], ['display_name' => $name, 'group' => 'T'])->id,
    ));
    $user->roles()->sync([$role->id]);

    return $user;
}

function researchModel(): DeviceModel
{
    return DeviceModel::create(['name' => 'BL-1100', 'channel_count' => 8]);
}

afterEach(function () {
    // File riset menumpang di folder firmware publik; bersihkan hasil tes.
    foreach (glob(public_path('firmware/models/BL1100r-vtest*.bin')) ?: [] as $file) {
        @unlink($file);
    }
    foreach (glob(public_path('firmware/models/rescue_BL1100test*.bin')) ?: [] as $file) {
        @unlink($file);
    }
});

it('no longer has a separate Firmware Riset page', function () {
    $this->actingAs(researchUser('superadmin'))
        // URL-nya tetap dipakai POST untuk unggah, tapi GET tidak menyajikan halaman.
        ->get('/production/research-firmware')
        ->assertMethodNotAllowed();

    expect(Route::has('production.research-firmware.index'))->toBeFalse();
});

it('gives the research builds to the superadmin on the Models page', function () {
    $model = researchModel();
    ResearchFirmware::create([
        'device_model_id' => $model->id, 'version' => 'BL1100r-vtest1', 'kind' => 'riset',
        'file_name' => 'BL1100r-vtest1.bin', 'file_path' => 'firmware/models/BL1100r-vtest1.bin',
        'is_active' => true,
    ]);

    $this->actingAs(researchUser('superadmin'))
        ->get(route('production.models.index'))
        ->assertOk()
        ->assertInertia(function (Assert $page) {
            // BL-1 (dari migrasi) ikut terdaftar, jadi cari BL-1100 lewat namanya.
            $page->component('production/models');
            $research = collect($page->toArray()['props']['models'])->firstWhere('name', 'BL-1100')['research'];

            expect($research['supportsRescue'])->toBeTrue()
                ->and($research['versionPrefix'])->toBe('BL1100r-v')
                ->and($research['rescuePrefix'])->toBe('rescue_BL1100')
                ->and($research['builds'][0]['version'])->toBe('BL1100r-vtest1')
                ->and($research['builds'][0]['isActive'])->toBeTrue();
        });
});

it('keeps the research builds away from everyone but the superadmin', function () {
    $model = researchModel();
    ResearchFirmware::create([
        'device_model_id' => $model->id, 'version' => 'BL1100r-vtest1', 'kind' => 'riset',
        'file_name' => 'BL1100r-vtest1.bin', 'file_path' => 'firmware/models/BL1100r-vtest1.bin',
    ]);

    $this->actingAs(researchUser('admin', ['production.view']))
        ->get(route('production.models.index'))
        ->assertOk()
        ->assertInertia(fn (Assert $page) => $page
            ->where('models', fn ($models) => collect($models)->every(fn ($m) => $m['research'] === null)));

    $this->post(route('production.research-firmware.store'), [
        'device_model_id' => $model->id, 'version' => 'BL1100r-vtest9',
        'firmware_file' => UploadedFile::fake()->create('x.bin', 4),
    ])->assertForbidden();
});

it('uploads riset and rescue firmware from the Models page and returns there', function () {
    $model = researchModel();
    $this->actingAs(researchUser('superadmin'));

    $this->post(route('production.research-firmware.store'), [
        'device_model_id' => $model->id, 'version' => 'BL1100r-vtest2', 'kind' => 'riset',
        'firmware_file' => UploadedFile::fake()->create('a.bin', 4),
    ])
        ->assertRedirect(route('production.models.index'))
        ->assertSessionHas('success');

    $this->post(route('production.research-firmware.store'), [
        'device_model_id' => $model->id, 'version' => 'rescue_BL1100test', 'kind' => 'rescue',
        'firmware_file' => UploadedFile::fake()->create('r.bin', 4),
    ])
        ->assertRedirect(route('production.models.index'))
        ->assertSessionHas('success');

    expect(ResearchFirmware::where('kind', 'riset')->count())->toBe(1)
        ->and(ResearchFirmware::where('kind', 'rescue')->count())->toBe(1)
        // Build riset pertama langsung aktif; rescue tidak pernah aktif.
        ->and(ResearchFirmware::where('kind', 'riset')->value('is_active'))->toBeTrue()
        ->and(ResearchFirmware::where('kind', 'rescue')->value('is_active'))->toBeFalse();
});

it('gives BL-1 Firmware Riset but no Firmware Rescue', function () {
    // Model BL-1 dibuat oleh migrasi: hanya Rilis dan Riset lewat OTA.
    $bl1 = DeviceModel::where('name', 'BL-1')->firstOrFail();
    expect($bl1->supports_rescue)->toBeFalse();
    $this->actingAs(researchUser('superadmin'));

    $this->get(route('production.models.index'))
        ->assertInertia(fn (Assert $page) => $page
            ->where('models', fn ($models) => collect($models)->firstWhere('name', 'BL-1')['research']['supportsRescue'] === false)
            ->where('models', fn ($models) => collect($models)->firstWhere('name', 'BL-1')['research']['versionPrefix'] === 'BL1r-v'));

    $this->post(route('production.research-firmware.store'), [
        'device_model_id' => $bl1->id, 'version' => 'rescue_BL1test', 'kind' => 'rescue',
        'firmware_file' => UploadedFile::fake()->create('r.bin', 4),
    ])->assertSessionHasErrors('kind');

    $this->post(route('production.research-firmware.store'), [
        'device_model_id' => $bl1->id, 'version' => 'BL1r-vtest1', 'kind' => 'riset',
        'firmware_file' => UploadedFile::fake()->create('a.bin', 4),
    ])->assertSessionHas('success');

    expect(ResearchFirmware::where('device_model_id', $bl1->id)->pluck('kind')->all())->toBe(['riset']);
    @unlink(public_path('firmware/models/BL1r-vtest1.bin'));
});
