<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Logger;
use App\Models\LoggerImage;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Validator;

class DeviceImageController extends Controller
{
    /**
     * POST /api/v1/device/image (multipart/form-data)
     *
     *   id_logger  ID Logger, sama dengan id_alat di device/push
     *   gambar     berkas JPEG/PNG, maksimal 2 MB
     */
    public function store(Request $request): JsonResponse
    {
        // Bukan $request->validate(): kamera tidak mengirim Accept: application/json,
        // dan tanpa itu Laravel menjawab 302, yang terbaca kamera seolah berhasil.
        $validator = Validator::make($request->all(), [
            'id_logger' => ['required', 'string'],
            'gambar' => ['required', 'image', 'mimes:jpg,jpeg,png', 'max:2048'],
        ]);

        if ($validator->fails()) {
            return response()->json([
                'success' => false,
                'message' => $validator->errors()->first(),
            ], 422);
        }

        $logger = Logger::where('device_identifier', $request->input('id_logger'))->first();

        if (! $logger) {
            return response()->json([
                'success' => false,
                'message' => 'Logger tidak ditemukan.',
            ], 404);
        }

        $file = $request->file('gambar');
        $path = $file->store("logger-images/{$logger->id}", 'local');

        // Disk 'local' tidak melempar exception; gagal tulis hanya mengembalikan false.
        if ($path === false) {
            return response()->json([
                'success' => false,
                'message' => 'Gambar gagal disimpan.',
            ], 500);
        }

        $image = LoggerImage::create([
            'logger_id' => $logger->id,
            'path' => $path,
            'size' => $file->getSize(),
        ]);

        return response()->json(['success' => true, 'id' => $image->id], 201);
    }
}
