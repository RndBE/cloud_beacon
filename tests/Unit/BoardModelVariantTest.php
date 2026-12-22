<?php

use App\Support\BoardModel;

it('identifies a BL-1 as its own board, never a BL11', function () {
    expect(BoardModel::variant('BL-1'))->toBe('BL1')
        // Even when registered with a cellular connection: BL-1 is tested first.
        ->and(BoardModel::variant('BL-1', null, 'cellular'))->toBe('BL1')
        ->and(BoardModel::slotLimits('BL1'))->toBe(['sensor' => 16, 'mapping' => 9]);
});

it('keeps the other board variants as they were', function () {
    expect(BoardModel::variant('BL-11'))->toBe('BL11')
        ->and(BoardModel::variant('BL11'))->toBe('BL11')
        ->and(BoardModel::variant('BL-110'))->toBe('BL110')
        ->and(BoardModel::variant('BL-1100'))->toBe('BL1100')
        ->and(BoardModel::variant('BL-11 LEO'))->toBe('BL11LEO');
});
