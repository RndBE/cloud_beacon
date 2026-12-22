<?php

use App\Models\DeviceModel;
use App\Models\Logger;
use App\Models\Role;
use App\Models\User;
use App\Services\IdHasher;
use Inertia\Testing\AssertableInertia as Assert;

function serialFirmwareAdmin(): User
{
    $user = User::factory()->create();
    $user->roles()->attach(Role::firstOrCreate(['name' => 'superadmin'], ['display_name' => 'Super Admin']));

    return $user;
}

it('offers the model firmware .bin for an update over serial on the logger page', function () {
    $user = serialFirmwareAdmin();
    DeviceModel::create([
        'name' => 'BL-1100',
        'firmware_version' => 'v2.2.3',
        'firmware_file_path' => 'firmware/models/BL-1100-v2.2.3.bin',
        'firmware_file_name' => 'BL-1100-v2.2.3.bin',
        'firmware_file_size' => 245760,
    ]);
    $logger = Logger::factory()->create(['user_id' => $user->id, 'model' => 'BL-1100']);

    $this->actingAs($user)
        ->get(route('loggers.show', IdHasher::encode($logger->id)))
        ->assertOk()
        ->assertInertia(fn (Assert $page) => $page
            ->where('logger.serialFirmware.url', '/firmware/models/BL-1100-v2.2.3.bin')
            ->where('logger.serialFirmware.fileName', 'BL-1100-v2.2.3.bin')
            ->where('logger.serialFirmware.version', 'v2.2.3')
            ->where('logger.serialFirmware.size', 245760));
});

it('has no serial firmware when the model has no file', function () {
    $user = serialFirmwareAdmin();
    $logger = Logger::factory()->create(['user_id' => $user->id, 'model' => 'NO-FIRMWARE']);

    $this->actingAs($user)
        ->get(route('loggers.show', IdHasher::encode($logger->id)))
        ->assertOk()
        ->assertInertia(fn (Assert $page) => $page->where('logger.serialFirmware', null));
});
