<?php

use App\Models\Logger;
use App\Models\Role;
use App\Models\Sensor;
use App\Models\User;
use App\Services\IdHasher;
use App\Services\MqttService;
use Inertia\Testing\AssertableInertia as Assert;

function digitalOutputOwner(): User
{
    $user = User::factory()->create();
    $user->roles()->attach(Role::firstOrCreate(['name' => 'superadmin'], ['display_name' => 'Super Admin']));

    return $user;
}

it('mirrors the digital outputs the logger holds, with default state and failsafe', function () {
    $user = digitalOutputOwner();
    $logger = Logger::factory()->create(['user_id' => $user->id]);
    $url = route('loggers.digital-outputs', IdHasher::encode($logger->id));

    $this->actingAs($user)->putJson($url, ['outputs' => [
        ['ch' => 1, 'name' => 'LED1', 'default_state' => 1, 'failsafe' => 1],
        ['ch' => 2, 'name' => 'LED2', 'default_state' => 0, 'failsafe' => 0],
    ]])->assertOk();

    $led1 = Sensor::where('logger_id', $logger->id)->where('channel', 1)->sole();
    expect($led1)->connection_type->toBe('digital')->analog_mode->toBe(3)
        ->name->toBe('LED1')->default_state->toBe(1)->failsafe->toBe(1);

    // The page hands them back, so the panel shows them after a reload.
    $this->get(route('loggers.show', IdHasher::encode($logger->id)))
        ->assertInertia(fn (Assert $page) => $page->where('logger.sensors', fn ($sensors) => collect($sensors)
            ->contains(fn ($s) => $s['name'] === 'LED1' && $s['defaultState'] === 1 && $s['failsafe'] === 1)));

    // Renaming ch 1 updates it in place; leaving ch 2 out (DEL) removes it.
    $this->putJson($url, ['outputs' => [['ch' => 1, 'name' => 'Pompa', 'default_state' => 0, 'failsafe' => 1]]])->assertOk();
    expect(Sensor::where('logger_id', $logger->id)->pluck('name')->all())->toBe(['Pompa']);
    expect($led1->fresh()->default_state)->toBe(0);
});

it('leaves other sensors alone when mirroring digital outputs', function () {
    $user = digitalOutputOwner();
    $logger = Logger::factory()->create(['user_id' => $user->id]);
    $input = Sensor::create([
        'logger_id' => $logger->id, 'name' => 'Pintu', 'type' => 'digital', 'connection_type' => 'digital',
        'channel' => 1, 'analog_mode' => 0, 'unit' => '', 'value' => 0, 'status' => 'active',
    ]);

    $this->actingAs($user)
        ->putJson(route('loggers.digital-outputs', IdHasher::encode($logger->id)), ['outputs' => []])
        ->assertOk();

    expect($input->fresh())->not->toBeNull();
});

it('validates digital outputs and needs a logger the user can manage', function () {
    $owner = digitalOutputOwner();
    $logger = Logger::factory()->create(['user_id' => $owner->id]);
    $url = route('loggers.digital-outputs', IdHasher::encode($logger->id));

    $this->actingAs($owner)
        ->putJson($url, ['outputs' => [['ch' => 9, 'name' => '', 'default_state' => 2, 'failsafe' => 3]]])
        ->assertJsonValidationErrors(['outputs.0.ch', 'outputs.0.name', 'outputs.0.default_state', 'outputs.0.failsafe']);

    $this->actingAs(User::factory()->create())->putJson($url, ['outputs' => []])->assertNotFound();
});

it('reads default state and failsafe of a mode-3 output from SENSORS GET', function () {
    $sensors = MqttService::parseSensorsResponse(['digital' => [['ch' => 2, 'mode' => 3, 's' => ['LED2', 1, 1]]]]);

    expect($sensors[0])->toMatchArray(['name' => 'LED2', 'channel' => 2, 'analog_mode' => 3, 'default_state' => 1, 'failsafe' => 1]);
});
