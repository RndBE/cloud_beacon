<?php

use App\Models\Logger;
use App\Services\LoggerHealthService;

it('has no Environment diagnostics for a BL-1', function () {
    $bl1 = new Logger(['model' => 'BL-1', 'temperature' => 35.8, 'humidity' => 0]);
    $other = new Logger(['model' => 'BL-110', 'temperature' => 35.8, 'humidity' => 0]);

    $a = LoggerHealthService::diagnose($bl1);
    $b = LoggerHealthService::diagnose($other);

    expect($a['categories'])->not->toHaveKey('environment')
        ->and($b['categories'])->toHaveKey('environment')
        ->and($b['totalChecks'] - $a['totalChecks'])->toBe(4);
});
