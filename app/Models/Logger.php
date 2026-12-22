<?php

namespace App\Models;

use Carbon\Carbon;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Logger extends Model
{
    use HasFactory;

    public const ACCESS_VIEW = 'view';

    public const ACCESS_MANAGE = 'manage';

    /**
     * Kanal firmware sebuah logger: rilis production, atau build riset R&D.
     * Default production, jadi semua unit lama tidak berubah perilakunya.
     */
    public const FIRMWARE_CHANNEL_PRODUCTION = 'production';

    public const FIRMWARE_CHANNEL_RESEARCH = 'research';

    public const FIRMWARE_CHANNELS = [
        self::FIRMWARE_CHANNEL_PRODUCTION,
        self::FIRMWARE_CHANNEL_RESEARCH,
    ];

    /**
     * Sensor types that are built-in to the logger hardware (not external).
     * These are read from MQTT INFO and stored on the loggers table directly.
     */
    public const BUILTIN_SENSOR_TYPES = ['voltage', 'temperature', 'humidity'];

    protected $fillable = [
        'user_id',
        'project_id',
        'remote_device_id',
        'name',
        'serial_number',
        'location',
        'timezone',
        'status',
        'connection_type',
        'firmware_version',
        'firmware_channel',
        'research_firmware_id',
        'last_seen_at',
        'ip_address',
        'mac_address',
        'model',
        'uptime',
        'cpu_usage',
        'memory_usage',
        'memory_total',
        'storage_usage',
        'storage_total',
        'signal_strength',
        'data_usage',
        'gateway',
        'dns',
        'subnet',
        'log_file_count',
        'config_backups',
        'last_config_backup_at',
        'battery',
        'temperature',
        'humidity',
        'power_rails',
        'power_read_at',
        'sim_info',
        'sim_read_at',
        'leo_send_config',
        'sdcard_total',
        'sdcard_used',
        'gps_lat',
        'gps_lng',
        'gps_alt',
        'device_identifier',
        'mqtt_topic',
        'last_connected_at',
        'dhcp_mode',
        'reboot_counter',
        'reboot_daily',
        'interval_read',
        'interval_send',
        'max_reset',
        'ministesy_enabled',
        'ministesy_key',
        'ministesy_interval',
        'ministesy_raw_forward',
        'ftp_host',
        'ftp_port',
        'ftp_user',
        'ftp_pass',
        'last_data_received_at',
        'ministesy_last_forwarded_at',
        'ministesy_last_forwarded_data_at',
        'logger_mode',
        'calibration_data',
        'calibrated_at',
        'last_sync_status',
        'last_sync_error',
        'last_synced_at',
    ];

    protected function casts(): array
    {
        return [
            'last_seen_at' => 'datetime',
            'last_config_backup_at' => 'datetime',
            'last_connected_at' => 'datetime',
            'last_data_received_at' => 'datetime',
            'last_synced_at' => 'datetime',
            'ministesy_last_forwarded_at' => 'datetime',
            'ministesy_last_forwarded_data_at' => 'datetime',
            'cpu_usage' => 'integer',
            'memory_usage' => 'integer',
            'memory_total' => 'integer',
            'storage_usage' => 'float',
            'storage_total' => 'float',
            'signal_strength' => 'integer',
            'log_file_count' => 'integer',
            'config_backups' => 'integer',
            'power_rails' => 'array',
            'power_read_at' => 'datetime',
            'sim_info' => 'array',
            'sim_read_at' => 'datetime',
            'leo_send_config' => 'array',
            'sdcard_total' => 'integer',
            'sdcard_used' => 'integer',
            'dhcp_mode' => 'boolean',
            'reboot_counter' => 'integer',
            'reboot_daily' => 'integer',
            'interval_read' => 'integer',
            'interval_send' => 'integer',
            'max_reset' => 'integer',
            'ministesy_enabled' => 'boolean',
            'ministesy_interval' => 'integer',
            'ministesy_raw_forward' => 'boolean',
            'ftp_port' => 'integer',
            'calibration_data' => 'array',
            'calibrated_at' => 'datetime',
        ];
    }

    /**
     * Indonesian time zones a station can sit in, keyed by IANA name.
     *
     * `offset` is the UTC offset the device RTC expects (the RTC protocol takes
     * a plain number, not an IANA name); `abbr` is the label shown next to
     * times in the UI. Indonesia observes no DST, so the offset never moves and
     * this mapping stays lossless in both directions.
     */
    public const TIMEZONES = [
        'Asia/Jakarta' => ['abbr' => 'WIB', 'offset' => 7],
        'Asia/Makassar' => ['abbr' => 'WITA', 'offset' => 8],
        'Asia/Jayapura' => ['abbr' => 'WIT', 'offset' => 9],
    ];

    /**
     * The wall clock this logger's readings are written in.
     *
     * NULL on the column means the logger was never given one, so it falls back
     * to the app timezone â€” which is what every logger used before the column
     * existed.
     */
    public function timezoneName(): string
    {
        return $this->timezone ?: config('app.timezone');
    }

    /** WIB / WITA / WIT, or the raw IANA name for a zone outside the list. */
    public function timezoneAbbr(): string
    {
        $name = $this->timezoneName();

        return self::TIMEZONES[$name]['abbr'] ?? $name;
    }

    /** UTC offset in hours, for writing the device RTC. */
    public function timezoneOffset(): int
    {
        $name = $this->timezoneName();

        return self::TIMEZONES[$name]['offset']
            ?? (int) (Carbon::now($name)->getOffset() / 3600);
    }

    /** Start of the logger's current day, on the logger's own clock. */
    public function today(): Carbon
    {
        return Carbon::today($this->timezoneName());
    }

    /**
     * The logger's wall-clock "now".
     *
     * sensor_logs.recorded_at holds the device's own wall clock, so anything
     * comparing against it â€” elapsed minutes today, future-date clamping â€”
     * has to read the clock in the same zone, not the server's.
     */
    public function now(): Carbon
    {
        return Carbon::now($this->timezoneName());
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(\App\Models\User::class);
    }

    public function assignedUsers(): BelongsToMany
    {
        return $this->belongsToMany(User::class, 'logger_user')
            ->withPivot('access_level')
            ->withTimestamps();
    }

    public function scopeVisibleTo(Builder $query, User $user): Builder
    {
        if ($user->isSuperAdmin()) {
            return $query;
        }

        return $query->where(function (Builder $query) use ($user) {
            $query->where('user_id', $user->id)
                ->orWhereHas('assignedUsers', fn (Builder $assignment) => $assignment->where('users.id', $user->id))
                ->orWhereHas('project.assignedUsers', fn (Builder $assignment) => $assignment
                    ->where('users.id', $user->id)
                    ->where('project_user.logger_scope', Project::LOGGER_SCOPE_ALL));
        });
    }

    public function scopeManageableBy(Builder $query, User $user): Builder
    {
        if ($user->isSuperAdmin()) {
            return $query;
        }

        return $query->where(function (Builder $query) use ($user) {
            $query->where('user_id', $user->id)
                ->orWhereHas('assignedUsers', fn (Builder $assignment) => $assignment
                    ->where('users.id', $user->id)
                    ->where('logger_user.access_level', self::ACCESS_MANAGE))
                ->orWhereHas('project.assignedUsers', fn (Builder $assignment) => $assignment
                    ->where('users.id', $user->id)
                    ->where('project_user.access_level', self::ACCESS_MANAGE)
                    ->where('project_user.logger_scope', Project::LOGGER_SCOPE_ALL));
        });
    }

    public function isManageableBy(User $user): bool
    {
        if ($user->isSuperAdmin() || $this->user_id === $user->id) {
            return true;
        }

        return $this->assignedUsers()
            ->where('users.id', $user->id)
            ->wherePivot('access_level', self::ACCESS_MANAGE)
            ->exists()
            || $this->project()
                ->whereHas('assignedUsers', fn (Builder $assignment) => $assignment
                    ->where('users.id', $user->id)
                    ->where('project_user.access_level', self::ACCESS_MANAGE)
                    ->where('project_user.logger_scope', Project::LOGGER_SCOPE_ALL))
                ->exists();
    }

    /**
     * The mode configuration for this logger.
     */
    public function modeConfig(): BelongsTo
    {
        return $this->belongsTo(LoggerMode::class, 'logger_mode', 'slug');
    }

    public function project(): BelongsTo
    {
        return $this->belongsTo(Project::class);
    }

    public function remoteDevice(): BelongsTo
    {
        return $this->belongsTo(RemoteDevice::class);
    }

    public function deviceModel(): BelongsTo
    {
        return $this->belongsTo(DeviceModel::class, 'model', 'name');
    }

    /** Build riset yang unit ini dipin ke sana; NULL = ikut build riset yang aktif. */
    public function researchFirmware(): BelongsTo
    {
        return $this->belongsTo(ResearchFirmware::class, 'research_firmware_id');
    }

    public function onResearchFirmware(): bool
    {
        return $this->firmware_channel === self::FIRMWARE_CHANNEL_RESEARCH;
    }

    /**
     * Firmware yang boleh ditawarkan ke unit ini lewat OTA, menurut kanalnya.
     *
     * Mengembalikan ['version' => .., 'file' => .., 'channel' => .., 'source' => ..]
     * atau null kalau tidak ada firmware terdaftar. `file` adalah plain filename
     * yang device harapkan (`ver + ".bin"`), karena device menyusun URL-nya sendiri
     * dari `http://be-stesy.cloud/firmware/models/{file}` — lihat protokol §3.26.
     *
     * Ini SATU-SATUNYA tempat yang menentukan versi target, supaya halaman
     * firmware, endpoint check, download dan install tidak bisa berbeda pendapat.
     */
    public function otaTarget(): ?array
    {
        if ($this->onResearchFirmware()) {
            $build = $this->researchFirmware
                ?: $this->deviceModel?->researchFirmwares()->where('is_active', true)->first();

            if (!$build) {
                return null;
            }

            return [
                'version' => $build->version,
                'file'    => $build->otaFileName(),
                'channel' => self::FIRMWARE_CHANNEL_RESEARCH,
                'source'  => $this->research_firmware_id ? 'pinned' : 'active',
                'notes'   => $build->notes,
            ];
        }

        $model = $this->deviceModel;
        if (!$model || !$model->firmware_version || !$model->firmware_file_path) {
            return null;
        }

        $fileName = $model->firmware_file_name ?: basename($model->firmware_file_path);

        return [
            // Production menyimpan label versi dan nama file secara terpisah, dan
            // device membandingkan `ver` dengan nama file tanpa ".bin" — jadi yang
            // dikirim adalah basename file, bukan kolom firmware_version.
            'version' => pathinfo($fileName, PATHINFO_FILENAME),
            'file'    => $fileName,
            'channel' => self::FIRMWARE_CHANNEL_PRODUCTION,
            'source'  => 'model',
            'notes'   => null,
        ];
    }

    public function sensors(): HasMany
    {
        return $this->hasMany(Sensor::class);
    }

    public function activityLogs(): HasMany
    {
        return $this->hasMany(ActivityLog::class);
    }

    public function maintenanceTickets(): HasMany
    {
        return $this->hasMany(MaintenanceTicket::class);
    }

    public function sensorLogs(): HasMany
    {
        return $this->hasMany(SensorLog::class);
    }

    public function integrations(): HasMany
    {
        return $this->hasMany(LoggerIntegration::class);
    }

    /**
     * External sensors only (excludes built-in battery/temperature/humidity).
     */
    public function externalSensors(): HasMany
    {
        return $this->hasMany(Sensor::class)
            ->where(function ($query) {
                // Include all sensors that have a connection_type (protocol sensors)
                // OR exclude built-in types (battery/temp/humidity logger readings)
                $query->whereNotNull('connection_type')
                    ->orWhereNotIn('type', self::BUILTIN_SENSOR_TYPES);
            });
    }

    /**
     * Create or update built-in sensor records from MQTT INFO response.
     *
     * Built-in sensors: battery (V), temperature (°C), humidity (%).
     * Uses updateOrCreate keyed on logger_id + type so sensors are created
     * on first provisioning and updated on every subsequent poll.
     */
    public function syncBuiltInSensors(array $mqttData): void
    {
        $sensorMap = [
            'battery' => [
                'name' => 'Battery',
                'type' => 'voltage',
                'unit' => 'V',
                'field' => 'battery',
                'min' => 0,
                'max' => 24,
            ],
            'temperature' => [
                'name' => 'Temperature',
                'type' => 'temperature',
                'unit' => '°C',
                'field' => 'temperature',
                'min' => -40,
                'max' => 85,
            ],
            'humidity' => [
                'name' => 'Humidity',
                'type' => 'humidity',
                'unit' => '%',
                'field' => 'humidity',
                'min' => 0,
                'max' => 100,
            ],
        ];

        foreach ($sensorMap as $key => $config) {
            $value = $mqttData[$config['field']] ?? null;
            if ($value === null) {
                continue;
            }

            Sensor::updateOrCreate(
                [
                    'logger_id' => $this->id,
                    'type' => $config['type'],
                    'name' => $config['name'],
                ],
                [
                    'value' => (float) $value,
                    'unit' => $config['unit'],
                    'status' => 'active',
                    'min_value' => $config['min'],
                    'max_value' => $config['max'],
                    'last_reading_at' => now(),
                ]
            );
        }
    }
}
