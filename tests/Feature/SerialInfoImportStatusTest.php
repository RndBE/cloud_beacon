<?php

use App\Models\Logger;
use App\Models\Role;
use App\Models\User;

/*
 * A wired (Web Serial) INFO sync must not flip a logger to "online": the cable only proves the PC
 * can reach the logger, not that the logger reaches the internet.
 */

function serialInfoPayload(): array
{
    return ['INFO' => ['SN1', 'DEV1', 'topic', '', '', '', '', '', 0, 100, 10, 1, 2, 3, -7.1, 110.2, 400.0, 13.5, 30.0, 50.0, 0, 1, 1, 5, 5, 0, 70, 'DEF', 'BL11-v2.2.5']];
}

it('keeps an offline logger offline after a wired INFO sync', function () {
    $user = User::factory()->create();
    $user->roles()->attach(Role::create(['name' => 'superadmin', 'display_name' => 'Super Admin']));
    $logger = Logger::factory()->create([
        'user_id' => $user->id,
        'device_identifier' => 'DEV1',
        'status' => 'offline',
        'last_seen_at' => '2026-12-01 08:00:00',
    ]);

    $this->actingAs($user)
        ->postJson('/api/serial/info/import', ['id_logger' => 'DEV1', 'info' => serialInfoPayload()])
        ->assertOk()
        ->assertJsonPath('success', true);

    $logger->refresh();
    expect($logger->status)->toBe('offline')
        ->and($logger->last_seen_at->toDateTimeString())->toBe('2026-12-01 08:00:00')
        ->and($logger->last_sync_status)->toBe('success')
        ->and($logger->firmware_version)->toBe('BL11-v2.2.5');
});
