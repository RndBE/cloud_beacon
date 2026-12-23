<?php

use App\Models\LoggerMode;
use App\Models\ModeProfile;
use App\Models\Permission;
use App\Models\Role;
use App\Models\User;
use App\Services\ModeProfiles\DbModeProfileCatalog;
use App\Services\ModeProfiles\HardcodedModeProfileCatalog;
use App\Services\ModeProfiles\ModeProfileCatalog;
use Inertia\Testing\AssertableInertia as Assert;

function modeProfileUser(array $permissions = ['production.mode-profiles']): User
{
    $user = User::factory()->create();
    $role = Role::create([
        'name' => 'mode-profile-'.str()->random(8),
        'display_name' => 'Mode Profile Test',
    ]);

    $role->permissions()->sync(collect($permissions)->map(fn (string $name) => Permission::firstOrCreate(
        ['name' => $name],
        ['display_name' => $name, 'group' => 'Production'],
    )->id));
    $user->roles()->sync([$role->id]);
    $user->load('roles.permissions');

    return $user;
}

function sampleTemplate(array $overrides = []): array
{
    return array_merge([
        'id' => 'tb-400-04',
        'name' => 'TB-400-04',
        'description' => 'Sensor curah hujan Modbus.',
        'enabled' => true,
        'disabled_reason' => null,
        'connection_type' => 'rs485',
        'user_inputs' => [[
            'key' => 'slave_id',
            'label' => 'Slave ID',
            'type' => 'number',
            'min' => 1,
            'max' => 10,
            'default' => 1,
            'required' => true,
        ]],
        'device' => [
            'device_name' => 'TB-400-04',
            'function_code' => 3,
            'register_address' => 0,
            'baudrate' => 9600,
            'serial_format' => '8N1',
        ],
        'parameters' => [[
            'name' => 'Rain_Day',
            'unit' => 'mm',
            'scale_factor' => 0.1,
            'register_address' => 0,
            'reg_count' => 1,
            'data_type_label' => 'Unsigned 16-bit',
            'fast_poll' => false,
        ]],
    ], $overrides);
}

function samplePayload(array $overrides = []): array
{
    return array_merge([
        'mode' => 'TESTMODE',
        'label' => 'Test Mode',
        'description' => 'Dipakai pengujian.',
        'enabled' => true,
        'disabled_reason' => null,
        'default_mapping' => ['TESTMODE.Rain_Day'],
        'roles' => [[
            'role' => 'rainfall',
            'label' => 'Sensor Curah Hujan',
            'required' => true,
            'mapping' => ['TESTMODE.Rain_Hour'],
            // Sensors live in the shared library (seeded by the mode_sensors migration).
            'sensors' => ['tb-400-04'],
        ]],
    ], $overrides);
}

function sensorPayload(array $overrides = []): array
{
    return sampleTemplate(array_merge(['id' => 'test-sensor', 'name' => 'Test Sensor'], $overrides));
}

// ── the cutover ───────────────────────────────────────────────────────────
//
// AppServiceProvider switched ModeProfileCatalog to the database in the same release that created
// the table. If the migration's seed drifts from HardcodedModeProfileCatalog, modes silently vanish
// from the Mode Profile Wizard — so the two must stay identical.

it('serves the database catalogue at runtime', function () {
    expect(app(ModeProfileCatalog::class))->toBeInstanceOf(DbModeProfileCatalog::class);
});

it('seeds every hardcoded profile into the database byte for byte', function () {
    $hardcoded = new HardcodedModeProfileCatalog;
    $db = new DbModeProfileCatalog;

    expect($hardcoded->all())->not->toBeEmpty();

    foreach ($hardcoded->all() as $mode => $expected) {
        expect($db->find($mode))->toEqual($expected, "profile {$mode} drifted from the seed");
    }

    expect(ModeProfile::count())->toBe(count($hardcoded->all()));
});

it('resolves a template through the database catalogue', function () {
    $db = new DbModeProfileCatalog;

    expect($db->template('ARR', 'rainfall', 'tb-400-04')['name'])->toBe('TB-400-04')
        ->and($db->template('ARR', 'rainfall', 'does-not-exist'))->toBeNull()
        ->and($db->find('NOPE'))->toBeNull();
});

it('looks a mode up case-insensitively', function () {
    expect((new DbModeProfileCatalog)->find('arr'))->not->toBeNull();
});

// ── page + CRUD ───────────────────────────────────────────────────────────

it('lists profiles with their role and template counts', function () {
    $this->actingAs(modeProfileUser())
        ->get(route('production.mode-profiles.index'))
        ->assertOk()
        ->assertInertia(fn (Assert $page) => $page
            ->component('production/mode-profiles')
            ->has('profiles')
            ->where('profiles.0.templateCount', fn ($count) => $count >= 0));
});

it('creates a profile the catalogue can immediately serve', function () {
    $this->actingAs(modeProfileUser())
        ->post(route('production.mode-profiles.store'), samplePayload())
        ->assertRedirect(route('production.mode-profiles.index'));

    $profile = (new DbModeProfileCatalog)->find('TESTMODE');

    expect($profile)->not->toBeNull()
        ->and($profile['label'])->toBe('Test Mode')
        ->and($profile['roles'][0]['mapping'])->toBe(['TESTMODE.Rain_Hour'])
        ->and($profile['default_mapping'])->toBe(['TESTMODE.Rain_Day'])
        ->and($profile['roles'][0]['templates'][0]['device']['baudrate'])->toBe(9600)
        ->and($profile['roles'][0]['templates'][0]['parameters'][0]['scale_factor'])->toBe(0.1);
});

it('updates a profile', function () {
    $user = modeProfileUser();
    $this->actingAs($user)->post(route('production.mode-profiles.store'), samplePayload());
    $created = ModeProfile::where('mode', 'TESTMODE')->firstOrFail();

    $this->actingAs($user)
        ->put(route('production.mode-profiles.update', $created->id), samplePayload([
            'label' => 'Label Baru',
            'enabled' => false,
            'disabled_reason' => 'Sedang direvisi',
        ]))
        ->assertRedirect(route('production.mode-profiles.index'));

    $profile = (new DbModeProfileCatalog)->find('TESTMODE');

    expect($profile['label'])->toBe('Label Baru')
        ->and($profile['enabled'])->toBeFalse()
        ->and($profile['disabled_reason'])->toBe('Sedang direvisi');
});

// Calibration is not editable on this page. Saving from here must not strip what the seed shipped,
// or applying a profile would stop calibrating the device.
it('preserves calibration data that the editor does not expose', function () {
    $arr = ModeProfile::where('mode', 'ARR')->firstOrFail();
    $definition = $arr->definition;
    $definition['automatic_calibration'] = ['kind' => 'test-marker'];
    $arr->update(['definition' => $definition]);

    $this->actingAs(modeProfileUser())
        ->put(route('production.mode-profiles.update', $arr->id), samplePayload([
            'mode' => 'ARR',
            'label' => 'ARR diedit',
        ]))
        ->assertRedirect();

    expect($arr->fresh()->definition['automatic_calibration'])->toBe(['kind' => 'test-marker']);
});

it('deletes a profile', function () {
    $user = modeProfileUser();
    $this->actingAs($user)->post(route('production.mode-profiles.store'), samplePayload());
    $created = ModeProfile::where('mode', 'TESTMODE')->firstOrFail();

    $this->actingAs($user)
        ->delete(route('production.mode-profiles.destroy', $created->id))
        ->assertRedirect(route('production.mode-profiles.index'));

    expect((new DbModeProfileCatalog)->find('TESTMODE'))->toBeNull();
});

// ── validation ────────────────────────────────────────────────────────────
//
// These templates are written to real hardware, so a malformed one must not reach the table.

it('rejects an invalid profile', function (array $overrides, string $field) {
    $this->actingAs(modeProfileUser())
        ->post(route('production.mode-profiles.store'), samplePayload($overrides))
        ->assertSessionHasErrors($field);
})->with([
    'lowercase mode' => [['mode' => 'lowercase'], 'mode'],
    'mode with spaces' => [['mode' => 'TWO WORDS'], 'mode'],
    'missing label' => [['label' => ''], 'label'],
    'unknown sensor key' => [
        ['roles' => [['role' => 'r', 'label' => 'R', 'required' => true, 'sensors' => ['no-such-sensor']]]],
        'roles.0.sensors.0',
    ],
    'same sensor twice' => [
        ['roles' => [['role' => 'r', 'label' => 'R', 'required' => true, 'sensors' => ['tb-400-04', 'tb-400-04']]]],
        'roles.0.sensors.0',
    ],
]);

// ── shared sensor library ─────────────────────────────────────────────────

it('lists the library with the modes that use each sensor', function () {
    $this->actingAs(modeProfileUser())
        ->get(route('production.mode-profiles.index'))
        ->assertInertia(fn (Assert $page) => $page
            ->has('sensors')
            ->where('sensors', fn ($sensors) => collect($sensors)->firstWhere('key', 'tb-400-04')['usedBy'] === ['ARR']));
});

it('lets two modes use the same library sensor', function () {
    $user = modeProfileUser();
    $apms = ModeProfile::where('mode', 'APMS')->firstOrFail();
    $roles = $apms->definition['roles'];
    $roles[1]['sensors'] = ['tb-400-04']; // APMS rainfall role, same sensor as ARR

    $this->actingAs($user)
        ->put(route('production.mode-profiles.update', $apms->id), [
            'mode' => 'APMS',
            'label' => $apms->label,
            'description' => null,
            'enabled' => true,
            'disabled_reason' => null,
            'default_mapping' => $apms->definition['default_mapping'] ?? [],
            'roles' => $roles,
        ])
        ->assertSessionHasNoErrors();

    $db = new DbModeProfileCatalog;

    expect($db->template('APMS', 'rainfall', 'tb-400-04')['name'])->toBe('TB-400-04')
        ->and($db->template('ARR', 'rainfall', 'tb-400-04')['name'])->toBe('TB-400-04');
});

it('refuses two sensors with the same template id in one role', function () {
    $user = modeProfileUser();
    // tb-400-04 and tb-400-04-awr both expose the template id "tb-400-04".
    $this->actingAs($user)
        ->post(route('production.mode-profiles.store'), samplePayload([
            'roles' => [['role' => 'rainfall', 'label' => 'R', 'required' => true, 'sensors' => ['tb-400-04', 'tb-400-04-awr']]],
        ]))
        ->assertSessionHasErrors('roles.0.sensors');
});

it('adds, edits and deletes a library sensor', function () {
    $user = modeProfileUser();

    $this->actingAs($user)
        ->post(route('production.mode-sensors.store'), sensorPayload())
        ->assertSessionHasNoErrors();
    expect(App\Models\ModeSensor::where('key', 'test-sensor')->exists())->toBeTrue();

    $this->actingAs($user)
        ->put(route('production.mode-sensors.update', 'test-sensor'), sensorPayload(['name' => 'Nama Baru']))
        ->assertSessionHasNoErrors();
    expect(App\Models\ModeSensor::where('key', 'test-sensor')->value('name'))->toBe('Nama Baru');

    $this->actingAs($user)
        ->delete(route('production.mode-sensors.destroy', 'test-sensor'))
        ->assertSessionHas('success');
    expect(App\Models\ModeSensor::where('key', 'test-sensor')->exists())->toBeFalse();
});

it('edits a sensor once for every mode that uses it', function () {
    $this->actingAs(modeProfileUser())
        ->put(route('production.mode-sensors.update', 'tb-400-04'), sampleTemplate(['name' => 'TB-400-04 rev B']))
        ->assertSessionHasNoErrors();

    expect((new DbModeProfileCatalog)->template('ARR', 'rainfall', 'tb-400-04')['name'])->toBe('TB-400-04 rev B');
});

it('does not delete a sensor a mode still uses', function () {
    $this->actingAs(modeProfileUser())
        ->delete(route('production.mode-sensors.destroy', 'tb-400-04'))
        ->assertSessionHas('error');

    expect(App\Models\ModeSensor::where('key', 'tb-400-04')->exists())->toBeTrue();
});

it('rejects a duplicate sensor id', function () {
    $this->actingAs(modeProfileUser())
        ->post(route('production.mode-sensors.store'), sensorPayload(['id' => 'tb-400-04']))
        ->assertSessionHasErrors('id');
});

it('rejects an invalid library sensor', function (array $overrides, string $field) {
    $this->actingAs(modeProfileUser())
        ->post(route('production.mode-sensors.store'), sensorPayload($overrides))
        ->assertSessionHasErrors($field);
})->with([
    'unknown connection type' => [['connection_type' => 'zigbee'], 'connection_type'],
    'bad baudrate' => [['device' => ['device_name' => 'X', 'function_code' => 3, 'register_address' => 0, 'baudrate' => 7777, 'serial_format' => '8N1']], 'device.baudrate'],
    'register out of range' => [['parameters' => [['name' => 'X', 'unit' => 'mm', 'scale_factor' => 1, 'register_address' => 99999, 'reg_count' => 1, 'data_type_label' => null, 'fast_poll' => false]]], 'parameters.0.register_address'],
]);

// ModeProfilePreviewService throws "MVP mode profile hanya mendukung template RS485" and
// ModeProfileApplyService only implements syncRs485Slave(). Saving a non-RS485 template would
// therefore produce something the wizard refuses to apply — reject it at the door instead.
it('accepts only RS485 sensors while the wizard supports nothing else', function (string $type, bool $ok) {
    $response = $this->actingAs(modeProfileUser())
        ->post(route('production.mode-sensors.store'), sensorPayload(['connection_type' => $type]));

    $ok
        ? $response->assertSessionHasNoErrors()
        : $response->assertSessionHasErrors('connection_type');
})->with([
    'rs485' => ['rs485', true],
    'rs232' => ['rs232', false],
    'analog' => ['analog', false],
    'digital' => ['digital', false],
]);

// Despite the name, reg_count carries the Modbus data TYPE code (1..27) — the firmware derives the
// register span from it (docs/modbus_data_type_codes.md). It was capped at 8 while the field was
// mistaken for a register count, which silently rejected every 64-bit and byte-swapped type.
it('accepts the whole Modbus dtype code range', function (int $code, bool $ok) {
    $response = $this->actingAs(modeProfileUser())
        ->post(route('production.mode-sensors.store'), sensorPayload([
            'parameters' => [[
                'name' => 'Nilai',
                'unit' => 'mm',
                'scale_factor' => 0.1,
                'register_address' => 0,
                'reg_count' => $code,
                'data_type_label' => 'X',
                'fast_poll' => false,
            ]],
        ]));

    $ok
        ? $response->assertSessionHasNoErrors()
        : $response->assertSessionHasErrors('parameters.0.reg_count');
})->with([
    'unsigned 16-bit (1)' => [1, true],
    'float32 big-endian (2)' => [2, true],
    'uint32 byte swap (8)' => [8, true],
    'int32 little-endian (10)' => [10, true],
    'uint64 (19)' => [19, true],
    'float64 top of range (27)' => [27, true],
    'zero is not a code' => [0, false],
    'past the table (28)' => [28, false],
]);

// reg_count lands on the sensor row as `quantity` (ModeProfileApplyService), so the code has to
// survive the round trip byte for byte — a shifted code decodes as a different data type.
it('round-trips reg_count through the library to the catalogue', function () {
    $user = modeProfileUser();
    $this->actingAs($user)
        ->post(route('production.mode-sensors.store'), sensorPayload([
            'parameters' => [[
                'name' => 'Total_32bit',
                'unit' => 'mm',
                'scale_factor' => 0.1,
                'register_address' => 4,
                'reg_count' => 2,
                'data_type_label' => 'Unsigned 32-bit',
                'fast_poll' => true,
            ]],
        ]))
        ->assertSessionHasNoErrors();

    $this->actingAs($user)
        ->post(route('production.mode-profiles.store'), samplePayload([
            'roles' => [['role' => 'rainfall', 'label' => 'R', 'required' => true, 'sensors' => ['test-sensor']]],
        ]))
        ->assertSessionHasNoErrors();

    $parameter = (new DbModeProfileCatalog)
        ->template('TESTMODE', 'rainfall', 'test-sensor')['parameters'][0];

    expect($parameter['reg_count'])->toBe(2)
        ->and($parameter['register_address'])->toBe(4)
        ->and($parameter['fast_poll'])->toBeTrue();
});

it('rejects a duplicate mode', function () {
    $this->actingAs(modeProfileUser())
        ->post(route('production.mode-profiles.store'), samplePayload(['mode' => 'ARR']))
        ->assertSessionHasErrors('mode');
});

// ── permission ────────────────────────────────────────────────────────────
//
// Deliberately separate from production.view: looking at the registry must not imply editing
// templates that get pushed to devices.

it('requires the mode-profiles permission', function () {
    $viewer = modeProfileUser(['production.view']);

    $this->actingAs($viewer)->get(route('production.mode-profiles.index'))->assertForbidden();
    $this->actingAs($viewer)->post(route('production.mode-profiles.store'), samplePayload())->assertForbidden();
});

it('requires authentication', function () {
    $this->get(route('production.mode-profiles.index'))->assertRedirect();
});

// ── calibration options follow the mode profile ───────────────────────────
it('offers the rain sensors ticked in the mode profile as calibration options', function () {
    $options = fn () => collect(
        LoggerMode::where('slug', 'APMS')->firstOrFail()->resolvedCalibrationFields(),
    )->firstWhere('key', 'arr_sensor')['options'];

    // APMS has no rainfall sensors ticked, so the calibration offers none: no stale fixed list.
    expect($options())->toBe([]);

    $profile = ModeProfile::where('mode', 'APMS')->firstOrFail();
    $definition = $profile->definition;
    foreach ($definition['roles'] as &$role) {
        if ($role['role'] === 'rainfall') {
            $role['sensors'] = ['sem400', 'rk-200-03'];
            unset($role['templates']);
        }
    }
    unset($role);
    $profile->update(['definition' => $definition]);

    // A sensor added in Mode Profiles shows up at once; unticked ones disappear.
    expect(collect($options())->pluck('value')->all())->toBe(['SEM400', 'RK-200-03']);
});

it('does the same for ARR, which has its own rainfall role', function () {
    $profile = ModeProfile::where('mode', 'ARR')->firstOrFail();
    $definition = $profile->definition;
    foreach ($definition['roles'] as &$role) {
        $role['sensors'] = ['rk-200-03'];
    }
    unset($role);
    $profile->update(['definition' => $definition]);

    $fields = collect(LoggerMode::where('slug', 'ARR')->firstOrFail()->resolvedCalibrationFields())
        ->firstWhere('key', 'sensor');

    expect(collect($fields['options'])->pluck('value')->all())->toBe(['RK-200-03']);
});
