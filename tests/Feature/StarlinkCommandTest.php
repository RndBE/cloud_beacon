<?php

use App\Models\User;

// BL-1 firmware 2.2.6 added STARLINK. The protocol endpoint only forwards allow-listed modules, so
// the card's SET/GET would be refused with 422 if it were missing from the list.
it('allows the STARLINK command through the protocol endpoint', function () {
    $this->actingAs(User::factory()->create());

    // An unknown logger answers 404 only after the allowlist check has passed.
    $this->postJson(route('api.mqtt.protocol.command'), [
        'id_logger' => 'no-such-logger',
        'module' => 'STARLINK',
        'payload' => ['STARLINK' => ['cmd' => 'GET']],
    ])->assertStatus(404);

    $this->postJson(route('api.mqtt.protocol.command'), [
        'id_logger' => 'no-such-logger',
        'module' => 'NOT_A_MODULE',
        'payload' => ['NOT_A_MODULE' => ['cmd' => 'GET']],
    ])->assertStatus(422);
});
