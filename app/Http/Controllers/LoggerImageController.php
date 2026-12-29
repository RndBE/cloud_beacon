<?php

namespace App\Http\Controllers;

use App\Models\Logger;
use App\Models\LoggerImage;
use App\Services\IdHasher;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\StreamedResponse;

/** Images a camera posted to /api/v1/device/image, for the Images tab of the logger page. */
class LoggerImageController extends Controller
{
    private const PER_PAGE = 24;

    /** Newest first; `before` is the id of the last image already shown. */
    public function index(Request $request, string $hash): JsonResponse
    {
        $before = $request->validate(['before' => ['nullable', 'integer', 'min:1']])['before'] ?? null;
        $query = LoggerImage::where('logger_id', $this->logger($hash)->id);
        $total = (clone $query)->count();

        // One extra row tells whether there is anything older to load.
        $images = $query
            ->when($before, fn ($q) => $q->where('id', '<', $before))
            ->latest('id')
            ->limit(self::PER_PAGE + 1)
            ->get();

        return response()->json([
            'total' => $total,
            'hasMore' => $images->count() > self::PER_PAGE,
            'images' => $images->take(self::PER_PAGE)->map(fn (LoggerImage $image) => [
                'id' => $image->id,
                'url' => route('loggers.images.file', ['id' => $hash, 'image' => $image->id], false),
                'size' => $image->size,
                'receivedAt' => $image->created_at->toIso8601String(),
            ])->values(),
        ]);
    }

    /** The file itself. It is on the private disk, so every view passes the logger access check. */
    public function file(string $hash, int $image): StreamedResponse
    {
        $logger = $this->logger($hash);
        $row = LoggerImage::where('logger_id', $logger->id)->findOrFail($image);
        abort_unless(Storage::disk('local')->exists($row->path), 404);

        $name = preg_replace('/[^A-Za-z0-9_-]+/', '-', (string) ($logger->device_identifier ?: $logger->id))
            .'_'.$row->created_at->setTimezone($logger->timezoneName())->format('Ymd_His')
            .'.'.pathinfo($row->path, PATHINFO_EXTENSION);

        // An image never changes once stored, so the browser may keep it.
        return Storage::disk('local')->response($row->path, $name, [
            'Cache-Control' => 'private, max-age=604800, immutable',
        ]);
    }

    private function logger(string $hash): Logger
    {
        $id = IdHasher::decode($hash);
        abort_unless($id, 404);

        return Logger::query()->visibleTo(auth()->user())->findOrFail($id);
    }
}
