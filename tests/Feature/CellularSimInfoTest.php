<?php

use App\Models\Logger;
use App\Models\Role;
use App\Models\User;
use App\Services\IdHasher;
use App\Services\MqttService;
use Inertia\Testing\AssertableInertia as Assert;

/*
 * BL11 (cellular) leaves the network block of INFO empty, so the Network Configuration card shows
 * what SIM GET returns instead: APN, network mode, access technology (rat), CSQ, registration.
 */

it('parses a full SIM GET reply', function () {
    expect(MqttService::parseSimResponse([
        'status' => 'on', 'csq' => 18, 'net' => 1, 'apn' => 'internet', 'netmode' => 'auto', 'rat' => 'LTE',
    ]))->toBe([
        'status' => 'ON', 'csq' => 18, 'rssi' => null, 'net' => 1, 'apn' => 'internet', 'netmode' => 'AUTO', 'rat' => 'LTE',
    ]);
});

it('keeps an RSSI the firmware reports', function () {
    expect(MqttService::parseSimResponse(['status' => 'ON', 'csq' => 18, 'rssi' => -77, 'apn' => 'internet']))
        ->toMatchArray(['csq' => 18, 'rssi' => -77]);
});

it('keeps fields an older firmware does not send as null instead of guessing them', function () {
    // Spec §3.11 has no netmode / rat; those arrived with newer firmware.
    expect(MqttService::parseSimResponse(['status' => 'ON', 'csq' => 18, 'net' => 1, 'apn' => 'internet']))
        ->toBe(['status' => 'ON', 'csq' => 18, 'rssi' => null, 'net' => 1, 'apn' => 'internet', 'netmode' => null, 'rat' => null]);
});

it('treats a board that does not support SIM as no reading', function () {
    expect(MqttService::parseSimResponse(['status' => 'NOT_SUPPORTED']))->toBeNull()
        ->and(MqttService::parseSimResponse([]))->toBeNull();
});

it('gives the stored SIM reading to the logger detail page', function () {
    $user = User::factory()->create();
    $user->roles()->attach(Role::create(['name' => 'superadmin', 'display_name' => 'Super Admin']));
    $logger = Logger::factory()->create([
        'user_id' => $user->id,
        'model' => 'BL-11',
        'connection_type' => 'cellular',
        'sim_info' => ['status' => 'ON', 'csq' => 18, 'net' => 1, 'apn' => 'internet', 'netmode' => 'AUTO', 'rat' => 'LTE'],
        'sim_read_at' => '2026-12-21 10:00:00',
    ]);

    $this->actingAs($user)
        ->get(route('loggers.show', IdHasher::encode($logger->id)))
        ->assertOk()
        ->assertInertia(fn (Assert $page) => $page
            ->where('logger.connectionType', 'cellular')
            ->where('logger.simInfo.apn', 'internet')
            ->where('logger.simInfo.rat', 'LTE')
            ->where('logger.simInfo.csq', 18)
            ->where('logger.simReadAt', '2026-12-21 10:00:00'));
});

it('sends no SIM reading for a logger that was never read', function () {
    $user = User::factory()->create();
    $user->roles()->attach(Role::create(['name' => 'superadmin', 'display_name' => 'Super Admin']));
    $logger = Logger::factory()->create(['user_id' => $user->id]);

    $this->actingAs($user)
        ->get(route('loggers.show', IdHasher::encode($logger->id)))
        ->assertInertia(fn (Assert $page) => $page
            ->where('logger.simInfo', null)
            ->where('logger.simReadAt', null));
});
