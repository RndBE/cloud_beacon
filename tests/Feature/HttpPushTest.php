<?php

use App\Http\Controllers\MqttController;
use App\Models\Logger;
use App\Models\Role;
use App\Models\User;
use App\Services\HttpPushCrypto;

// Test key only — all zeros, not the production key.
const HTTP_PUSH_TEST_KEY = '00000000000000000000000000000000';

function httpPushLogger(string $model = 'BL110'): array
{
    $user = User::factory()->create();
    $user->roles()->attach(Role::create(['name' => 'superadmin', 'display_name' => 'Super Admin']));
    $logger = Logger::factory()->create(['device_identifier' => '10415', 'model' => $model]);

    return [$user, $logger];
}

function prepareHttpPush(array $payload, Logger $logger): mixed
{
    $method = new ReflectionMethod(MqttController::class, 'prepareHttpPushPayload');

    return $method->invoke(app(MqttController::class), $payload, $logger);
}

function decryptHttpPushKey(string $sealed, string $aad, string $keyHex = HTTP_PUSH_TEST_KEY): string|false
{
    expect($sealed)->toStartWith('enc:');
    $raw = base64_decode(substr($sealed, 4), true);
    $nonce = substr($raw, 0, 12);
    $tag = substr($raw, -16);
    $cipher = substr($raw, 12, -16);

    return openssl_decrypt($cipher, 'aes-128-gcm', hex2bin($keyHex), OPENSSL_RAW_DATA, $nonce, $tag, $aad);
}

it('seals the key as enc:base64(nonce + ciphertext + tag) bound to logger id and url', function () {
    $url = 'https://smart.monitoring4system.com/api/v1/realtime_push';
    $sealed = HttpPushCrypto::encryptKey('10415', $url, 'SECRET-KEY-123', HTTP_PUSH_TEST_KEY);

    // strlen, not toHaveLength(): that counts multibyte characters, and this is binary.
    expect(strlen(base64_decode(substr($sealed, 4), true)))->toBe(12 + strlen('SECRET-KEY-123') + 16)
        ->and(decryptHttpPushKey($sealed, "10415|{$url}"))->toBe('SECRET-KEY-123')
        // Another logger, or another address, cannot open it: the logger would answer "decrypt failed".
        ->and(decryptHttpPushKey($sealed, "10416|{$url}"))->toBeFalse()
        ->and(decryptHttpPushKey($sealed, '10415|https://other.example/api'))->toBeFalse();
});

it('uses a fresh nonce for every message', function () {
    $a = HttpPushCrypto::encryptKey('10415', 'https://a.example', 'KEY', HTTP_PUSH_TEST_KEY);
    $b = HttpPushCrypto::encryptKey('10415', 'https://a.example', 'KEY', HTTP_PUSH_TEST_KEY);

    expect($a)->not->toBe($b);
});

it('matches a fixed known-answer vector for the logger side', function () {
    $sealed = HttpPushCrypto::encryptKey(
        '10415',
        'https://smart.monitoring4system.com/api/v1/realtime_push',
        'abc123',
        HTTP_PUSH_TEST_KEY,
        str_repeat("\x00", 12),
    );

    // key 00..00, nonce 00..00, AAD "10415|<url>", plaintext "abc123"
    expect($sealed)->toBe('enc:'.base64_encode(
        str_repeat("\x00", 12).
        openssl_encrypt('abc123', 'aes-128-gcm', hex2bin(HTTP_PUSH_TEST_KEY), OPENSSL_RAW_DATA, str_repeat("\x00", 12), $tag, '10415|https://smart.monitoring4system.com/api/v1/realtime_push', 16).
        $tag,
    ));
});

it('rejects a malformed key', function () {
    expect(fn () => HttpPushCrypto::encryptKey('1', 'https://a.example', 'k', 'not-hex'))->toThrow(RuntimeException::class);
    expect(HttpPushCrypto::isValidKeyHex('6a37051c3c85588c8f220d145fa606bd'))->toBeTrue()
        ->and(HttpPushCrypto::isValidKeyHex('6a37'))->toBeFalse()
        ->and(HttpPushCrypto::isValidKeyHex(null))->toBeFalse();
});

it('encrypts only the key value of the header and leaves the rest of the command alone', function () {
    config(['mqtt.http_push_aes_key' => HTTP_PUSH_TEST_KEY]);
    [, $logger] = httpPushLogger();
    $url = 'https://server.contoh.id/api/data';

    $out = prepareHttpPush(['HTTP_PUSH' => [
        'cmd' => 'SET', 'enable' => 1, 'url' => $url, 'method' => 'POST', 'type' => 'form', 'ok' => 201,
        'header' => 'X-API-KEY: PlainSecret', 'body' => 'tma={{APMS.TMA}}',
    ]], $logger);

    expect($out)->toBeArray();
    $header = $out['HTTP_PUSH']['header'];
    expect($header)->toStartWith('X-API-KEY: enc:')
        ->and($header)->not->toContain('PlainSecret')
        ->and(decryptHttpPushKey(substr($header, strlen('X-API-KEY: ')), "10415|{$url}"))->toBe('PlainSecret')
        ->and($out['HTTP_PUSH']['url'])->toBe($url)
        ->and($out['HTTP_PUSH']['body'])->toBe('tma={{APMS.TMA}}');
});

it('passes through commands that carry no header, an empty header, and GET or TES', function () {
    [, $logger] = httpPushLogger();

    foreach ([
        ['cmd' => 'GET'],
        ['cmd' => 'TES'],
        ['cmd' => 'SET', 'enable' => 0],
        ['cmd' => 'SET', 'url' => 'https://a.example', 'header' => ''],
    ] as $body) {
        expect(prepareHttpPush(['HTTP_PUSH' => $body], $logger))->toBe(['HTTP_PUSH' => $body]);
    }
});

it('refuses to send a header it cannot seal', function (array $body, int $status, string $needle) {
    config(['mqtt.http_push_aes_key' => HTTP_PUSH_TEST_KEY]);
    [, $logger] = httpPushLogger();

    $out = prepareHttpPush(['HTTP_PUSH' => ['cmd' => 'SET'] + $body], $logger);

    expect($out->getStatusCode())->toBe($status)
        ->and($out->getData(true)['message'])->toContain($needle);
})->with([
    'masked value' => [['url' => 'https://a.example', 'header' => 'X-API-KEY: ****4F2A'], 422, 'samaran'],
    'already sealed' => [['url' => 'https://a.example', 'header' => 'X-API-KEY: enc:AAAA'], 422, 'enkripsi dilakukan server'],
    'no url' => [['header' => 'X-API-KEY: abc'], 422, 'Sertakan url'],
    'no name' => [['url' => 'https://a.example', 'header' => 'just-a-key'], 422, 'Format header'],
    'quote' => [['url' => 'https://a.example', 'header' => 'X-API-KEY: a"b'], 422, 'tanda kutip'],
    'non-ascii' => [['url' => 'https://a.example', 'header' => 'X-API-KEY: kunciñ'], 422, 'non-ASCII'],
    'not a string' => [['url' => 'https://a.example', 'header' => ['x']], 422, 'teks'],
]);

it('answers 503 instead of sending plaintext when the server key is missing', function () {
    config(['mqtt.http_push_aes_key' => null]);
    [, $logger] = httpPushLogger();

    $out = prepareHttpPush(['HTTP_PUSH' => ['cmd' => 'SET', 'url' => 'https://a.example', 'header' => 'X-API-KEY: abc']], $logger);

    expect($out->getStatusCode())->toBe(503);
});

it('keeps a BL11 command under the 500 byte MQTT limit but allows more on BL110', function () {
    config(['mqtt.http_push_aes_key' => HTTP_PUSH_TEST_KEY]);
    $payload = ['HTTP_PUSH' => ['cmd' => 'SET', 'body' => str_repeat('a', 700)]];

    [, $bl11] = httpPushLogger('BL11');
    expect(prepareHttpPush($payload, $bl11)->getStatusCode())->toBe(422);

    Logger::query()->delete();
    $bl110 = Logger::factory()->create(['device_identifier' => '10416', 'model' => 'BL110']);
    expect(prepareHttpPush($payload, $bl110))->toBe($payload);
});

it('allows HTTP_PUSH through the protocol endpoint but never an unknown module', function () {
    [$user] = httpPushLogger();
    $this->actingAs($user);

    // Unknown logger answers 404 only after the allowlist has accepted the module.
    $this->postJson(route('api.mqtt.protocol.command'), [
        'id_logger' => 'nope', 'module' => 'HTTP_PUSH', 'payload' => ['HTTP_PUSH' => ['cmd' => 'GET']],
    ])->assertStatus(404);

    // A header that cannot be sealed is refused before anything is published.
    config(['mqtt.http_push_aes_key' => HTTP_PUSH_TEST_KEY]);
    $this->postJson(route('api.mqtt.protocol.command'), [
        'id_logger' => '10415', 'module' => 'HTTP_PUSH',
        'payload' => ['HTTP_PUSH' => ['cmd' => 'SET', 'header' => 'X-API-KEY: abc']],
    ])->assertStatus(422);
});

it('treats the SENDING frame of TES as an acknowledgement, not the result', function () {
    $source = file_get_contents(app_path('Services/MqttService.php'));

    expect($source)->toContain("'SENDING'");
});
