<?php

use App\Models\Logger;
use App\Models\LoggerImage;
use App\Models\Permission;
use App\Models\Role;
use App\Models\User;
use App\Services\IdHasher;
use Illuminate\Support\Facades\Storage;

beforeEach(function () {
    Storage::fake('local');

    $role = Role::create(['name' => 'image-viewer', 'display_name' => 'Image Viewer']);
    $role->permissions()->attach(Permission::firstOrCreate(
        ['name' => 'loggers.view'],
        ['display_name' => 'loggers.view', 'group' => 'Test'],
    )->id);
    $this->user = User::factory()->create();
    $this->user->roles()->attach($role->id);

    $this->logger = Logger::factory()->create(['user_id' => $this->user->id, 'device_identifier' => 'CAM 01']);
    $this->url = '/loggers/'.IdHasher::encode($this->logger->id).'/images';
});

function seedImage(Logger $logger, string $content = 'jpeg'): LoggerImage
{
    $path = "logger-images/{$logger->id}/".str()->random(12).'.jpg';
    Storage::disk('local')->put($path, $content);

    return LoggerImage::create(['logger_id' => $logger->id, 'path' => $path, 'size' => strlen($content)]);
}

it('lists only this logger\'s images, newest first', function () {
    $old = seedImage($this->logger);
    $new = seedImage($this->logger);
    seedImage(Logger::factory()->create());

    $this->actingAs($this->user)->getJson($this->url)
        ->assertOk()
        ->assertJsonPath('total', 2)
        ->assertJsonPath('hasMore', false)
        ->assertJsonPath('images.*.id', [$new->id, $old->id])
        ->assertJsonPath('images.0.url', "{$this->url}/{$new->id}");
});

it('pages through older images without gaps or repeats', function () {
    $ids = collect(range(1, 25))->map(fn () => seedImage($this->logger)->id)->reverse()->values();

    $first = $this->actingAs($this->user)->getJson($this->url)->assertJsonPath('hasMore', true)->json('images.*.id');
    $second = $this->getJson("{$this->url}?before=".end($first))->assertJsonPath('hasMore', false)->json('images.*.id');

    expect([...$first, ...$second])->toBe($ids->all());
});

it('serves the file inline under a readable name', function () {
    $image = seedImage($this->logger, 'isi-foto');

    $response = $this->actingAs($this->user)->get("{$this->url}/{$image->id}")->assertOk();

    expect($response->streamedContent())->toBe('isi-foto')
        ->and($response->headers->get('content-disposition'))->toStartWith('inline')->toContain('CAM-01_');
});

it('hides images of a logger the user cannot see', function () {
    $other = Logger::factory()->create();
    $image = seedImage($other);
    $url = '/loggers/'.IdHasher::encode($other->id).'/images';

    $this->actingAs($this->user);
    $this->getJson($url)->assertNotFound();
    $this->get("{$url}/{$image->id}")->assertNotFound();
    // Nor through the URL of a logger they can see.
    $this->get("{$this->url}/{$image->id}")->assertNotFound();
});

it('requires a login', function () {
    $image = seedImage($this->logger);

    $this->get("{$this->url}/{$image->id}")->assertRedirect('/login');
});
