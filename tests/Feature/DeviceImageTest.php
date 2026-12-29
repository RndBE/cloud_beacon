<?php

use App\Models\Logger;
use App\Models\LoggerImage;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;

beforeEach(function () {
    Storage::fake('local');
    $this->logger = Logger::factory()->create(['device_identifier' => 'CAM-TEST-001']);
});

// post(), not postJson(): the camera sends multipart without an Accept header.
function postImage($test, array $data)
{
    return $test->post('/api/v1/device/image', $data);
}

it('stores the image on the private disk and records it for the logger', function () {
    postImage($this, [
        'id_logger' => 'CAM-TEST-001',
        'gambar' => UploadedFile::fake()->image('foto.jpg', 640, 480),
    ])->assertCreated()->assertJson(['success' => true]);

    $image = LoggerImage::sole();
    expect($image->logger_id)->toBe($this->logger->id)
        ->and($image->size)->toBeGreaterThan(0);
    Storage::disk('local')->assertExists($image->path);
});

it('answers 404 for an unknown logger and stores nothing', function () {
    postImage($this, [
        'id_logger' => 'TIDAK-ADA',
        'gambar' => UploadedFile::fake()->image('foto.jpg'),
    ])->assertNotFound()->assertJson(['success' => false]);

    expect(LoggerImage::count())->toBe(0)
        ->and(Storage::disk('local')->allFiles())->toBe([]);
});

it('answers 422 JSON, not a redirect, when a field is missing', function (array $data) {
    postImage($this, $data)->assertStatus(422)->assertJson(['success' => false]);
})->with([
    'no image' => [['id_logger' => 'CAM-TEST-001']],
    'id is not a string' => [['id_logger' => ['x']]],
    'empty' => [[]],
]);

it('rejects a file that only pretends to be a JPEG', function () {
    // A real UploadedFile: the fake one reports its type from the name, not the content.
    $tmp = tempnam(sys_get_temp_dir(), 'img');
    file_put_contents($tmp, '<?php echo 1;');

    postImage($this, [
        'id_logger' => 'CAM-TEST-001',
        'gambar' => new UploadedFile($tmp, 'foto.jpg', 'image/jpeg', null, true),
    ])->assertStatus(422);

    expect(LoggerImage::count())->toBe(0);
});

it('rejects an image over 2 MB', function () {
    postImage($this, [
        'id_logger' => 'CAM-TEST-001',
        'gambar' => UploadedFile::fake()->image('foto.jpg')->size(2049),
    ])->assertStatus(422);
});

it('limits each logger to 10 images a minute', function () {
    $data = ['id_logger' => 'CAM-TEST-001'];
    foreach (range(1, 10) as $i) {
        postImage($this, $data)->assertStatus(422);
    }

    postImage($this, $data)->assertTooManyRequests();
    postImage($this, ['id_logger' => 'CAM-LAIN'])->assertStatus(422);
});
