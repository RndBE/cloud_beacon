<?php

use App\Http\Controllers\AssistantController;
use App\Http\Controllers\AssistantConversationController;
use App\Http\Controllers\CloudWebSessionController;
use App\Http\Controllers\DashboardController;
use App\Http\Controllers\DeviceModelController;
use App\Http\Controllers\DigitalOutputController;
use App\Http\Controllers\ForwardingLogController;
use App\Http\Controllers\GcmBindingController;
use App\Http\Controllers\IntegrationController;
use App\Http\Controllers\LoggerController;
use App\Http\Controllers\LoggerImageController;
use App\Http\Controllers\LoggerModeController;
use App\Http\Controllers\MaintenanceTicketController;
use App\Http\Controllers\ModeProfileAdminController;
use App\Http\Controllers\ModeProfileController;
use App\Http\Controllers\ModeSensorController;
use App\Http\Controllers\ModuleFirmwareController;
use App\Http\Controllers\ModuleProfileController;
use App\Http\Controllers\MqttController;
use App\Http\Controllers\OtaController;
use App\Http\Controllers\ProductionController;
use App\Http\Controllers\ProductionModuleController;
use App\Http\Controllers\ProjectController;
use App\Http\Controllers\ResearchFirmwareController;
use App\Http\Controllers\RoleController;
use App\Http\Controllers\SecurityCableController;
use App\Http\Controllers\SecurityCardController;
use App\Http\Controllers\SecurityDeviceController;
use App\Http\Controllers\SecurityDeviceStatusController;
use App\Http\Controllers\SecurityPairingController;
use App\Http\Controllers\SecurityStockController;
use App\Http\Controllers\TopologyController;
use App\Http\Controllers\UserManagementController;
use Illuminate\Support\Facades\Route;

Route::get('/', function () {
    if (auth()->check()) {
        return redirect()->route('dashboard');
    }

    return redirect()->route('login');
})->name('home');

Route::middleware(['auth', 'verified'])->group(function () {
    Route::get('dashboard', [DashboardController::class, 'index'])
        ->middleware('permission:dashboard.view')
        ->name('dashboard');

    Route::get('topology', [TopologyController::class, 'index'])
        ->middleware('permission:topology.view')
        ->name('topology');

    Route::get('forwarding-logs', [ForwardingLogController::class, 'index'])
        ->middleware('permission:loggers.view')
        ->name('forwarding-logs.index');

    Route::get('forwarding-logs/{id}/payload', [ForwardingLogController::class, 'payload'])
        ->middleware('permission:loggers.view')
        ->name('forwarding-logs.payload');

    Route::get('maintenance', [MaintenanceTicketController::class, 'index'])
        ->middleware('permission:maintenance.view')
        ->name('maintenance.index');
    Route::post('maintenance', [MaintenanceTicketController::class, 'store'])
        ->middleware('permission:maintenance.create')
        ->name('maintenance.store');
    Route::get('maintenance/{maintenance}', [MaintenanceTicketController::class, 'show'])
        ->middleware('permission:maintenance.view')
        ->name('maintenance.show');
    Route::put('maintenance/{maintenance}', [MaintenanceTicketController::class, 'update'])
        ->middleware('permission:maintenance.update')
        ->name('maintenance.update');
    Route::delete('maintenance/{maintenance}', [MaintenanceTicketController::class, 'destroy'])
        ->middleware('permission:maintenance.delete')
        ->name('maintenance.destroy');

    Route::get('loggers', [LoggerController::class, 'index'])
        ->middleware('permission:loggers.view')
        ->name('loggers.index');
    Route::get('loggers/{id}/protocol', [LoggerController::class, 'protocol'])
        ->middleware('permission:loggers.view')
        ->name('loggers.protocol');
    Route::get('loggers/{id}/security', [SecurityDeviceController::class, 'show'])
        ->middleware('permission:loggers.view')
        ->name('loggers.security');
    Route::post('loggers/{id}/security/pairings', [SecurityPairingController::class, 'start'])
        ->middleware('permission:loggers.create')
        ->name('loggers.security.pairings.start');
    Route::get('loggers/{id}/security/pairings/{pairing}', [SecurityPairingController::class, 'status'])
        ->middleware('permission:loggers.view')
        ->name('loggers.security.pairings.status');
    Route::delete('loggers/{id}/security/pairings/{pairing}', [SecurityPairingController::class, 'cancel'])
        ->middleware('permission:loggers.create')
        ->name('loggers.security.pairings.cancel');
    Route::delete('loggers/{id}/security/device', [SecurityPairingController::class, 'unpair'])
        ->middleware('permission:loggers.create')
        ->name('loggers.security.unpair');
    Route::get('loggers/{id}/security/cards', [SecurityCardController::class, 'index'])
        ->middleware('permission:loggers.create')
        ->name('loggers.security.cards.index');
    Route::post('loggers/{id}/security/command', [SecurityCardController::class, 'command'])
        ->middleware('permission:loggers.create')
        ->name('loggers.security.command');
    Route::post('loggers/{id}/security/cable/nonce', [SecurityCableController::class, 'nonce'])
        ->middleware('permission:loggers.create')
        ->name('loggers.security.cable.nonce');
    Route::post('loggers/{id}/security/cable/proof', [SecurityCableController::class, 'proof'])
        ->middleware('permission:loggers.create')
        ->name('loggers.security.cable.proof');
    Route::post('loggers/{id}/security/sign', [SecurityCardController::class, 'sign'])
        ->middleware('permission:loggers.create')
        ->name('loggers.security.sign');
    Route::put('loggers/{id}/security/serial-log/{log}', [SecurityCardController::class, 'serialResult'])
        ->middleware('permission:loggers.create')
        ->name('loggers.security.serial-result');
    Route::post('loggers/{id}/security/serial-log', [SecurityCardController::class, 'serialLog'])
        ->middleware('permission:loggers.create')
        ->name('loggers.security.serial-log');
    Route::get('loggers/{id}/security/cards/holders', [SecurityCardController::class, 'holders'])
        ->middleware('permission:loggers.create')
        ->name('loggers.security.cards.holders');
    Route::post('loggers/{id}/security/cards/holder', [SecurityCardController::class, 'holder'])
        ->middleware('permission:loggers.create')
        ->name('loggers.security.cards.holder');
    Route::post('loggers/{id}/security/siren-off', [SecurityCardController::class, 'sirenOff'])
        ->middleware('permission:loggers.create')
        ->name('loggers.security.siren-off');
    Route::post('loggers/{id}/security/snap', [SecurityCardController::class, 'snap'])
        ->middleware('permission:loggers.create')
        ->name('loggers.security.snap');
    Route::post('loggers/{id}/security/ping', [SecurityCardController::class, 'ping'])
        ->middleware('permission:loggers.create')
        ->name('loggers.security.ping');
    Route::get('loggers/{id}/security/wifi', [SecurityCardController::class, 'wifi'])
        ->middleware('permission:loggers.create')
        ->name('loggers.security.wifi');
    Route::get('loggers/{id}/security/wifi/result', [SecurityCardController::class, 'wifiResult'])
        ->middleware('permission:loggers.create')
        ->name('loggers.security.wifi.result');
    Route::get('loggers/{id}/security/photo', [SecurityCardController::class, 'photo'])
        ->middleware('permission:loggers.create')
        ->name('loggers.security.photo');
    Route::get('loggers/{id}/images', [LoggerImageController::class, 'index'])
        ->middleware('permission:loggers.view')
        ->name('loggers.images.index');
    Route::get('loggers/{id}/images/{image}', [LoggerImageController::class, 'file'])
        ->middleware('permission:loggers.view')
        ->whereNumber('image')
        ->name('loggers.images.file');
    Route::get('loggers/{id}', [LoggerController::class, 'show'])
        ->middleware('permission:loggers.view')
        ->name('loggers.show');
    Route::post('loggers', [LoggerController::class, 'store'])
        ->middleware('permission:loggers.create')
        ->name('loggers.store');
    Route::delete('loggers/{id}', [LoggerController::class, 'destroy'])
        ->middleware('permission:loggers.delete')
        ->name('loggers.destroy');

    Route::get('production', [ProductionController::class, 'index'])
        ->middleware('permission:production.view')
        ->name('production.index');
    Route::get('production/provision', [ProductionController::class, 'provision'])
        ->middleware('permission:production.provision')
        ->name('production.provision');
    Route::post('production/provision/register', [ProductionController::class, 'storeProvisioned'])
        ->middleware('permission:production.provision')
        ->name('production.provision.register');
    Route::post('production/provision/gcm', [ProductionModuleController::class, 'storeProvisioned'])
        ->middleware('permission:production.provision')
        ->name('production.provision.gcm');
    // Bench test unit QC 'pending' lewat USB — perintah protokolnya dikirim dari browser
    // (Web Serial), server hanya menyiapkan daftar unit dan menyimpan hasil ujinya.
    Route::get('production/testing', [ProductionController::class, 'testing'])
        ->middleware('permission:production.testing')
        ->name('production.testing');
    Route::post('production/testing/{id}/result', [ProductionController::class, 'storeTestResult'])
        ->middleware('permission:production.testing')
        ->name('production.testing.result');
    Route::post('production', [ProductionController::class, 'store'])
        ->middleware('permission:production.create')
        ->name('production.store');
    Route::post('production/import', [ProductionController::class, 'import'])
        ->middleware('permission:production.import')
        ->name('production.import');
    Route::put('production/{id}', [ProductionController::class, 'update'])
        ->middleware('permission:production.create')
        ->name('production.update');
    Route::delete('production/{id}', [ProductionController::class, 'destroy'])
        ->middleware('permission:production.delete')
        ->name('production.destroy');

    Route::post('production/security-devices', [SecurityStockController::class, 'store'])
        ->middleware('permission:production.create')
        ->name('production.security-devices.store');
    Route::post('production/module-firmware', [ModuleFirmwareController::class, 'update'])
        ->middleware('permission:production.create')
        ->name('production.module-firmware.update');
    Route::post('production/module-profile', [ModuleProfileController::class, 'update'])
        ->middleware('permission:production.create')
        ->name('production.module-profile.update');
    Route::post('production/modules', [ProductionModuleController::class, 'store'])
        ->middleware('permission:production.create')
        ->name('production.modules.store');
    Route::put('production/modules/{module}', [ProductionModuleController::class, 'update'])
        ->middleware('permission:production.create')
        ->name('production.modules.update');
    Route::delete('production/modules/{module}', [ProductionModuleController::class, 'destroy'])
        ->middleware('permission:production.delete')
        ->name('production.modules.destroy');
    Route::post('production/security-devices/import', [SecurityStockController::class, 'import'])
        ->middleware('permission:production.import')
        ->name('production.security-devices.import');
    Route::put('production/security-devices/{deviceId}', [SecurityStockController::class, 'update'])
        ->middleware('permission:production.create')
        ->name('production.security-devices.update');
    Route::delete('production/security-devices/{deviceId}', [SecurityStockController::class, 'destroy'])
        ->middleware('permission:production.delete')
        ->name('production.security-devices.destroy');
    Route::put('production/security-devices/{deviceId}/qc', [SecurityStockController::class, 'updateQc'])
        ->middleware('permission:production.create')
        ->name('production.security-devices.qc');
    // Device status pages: reachable from the list (production.view) and from the logger
    // tab (loggers.view); the controller then checks the device's logger is visible.
    Route::get('production/security-devices/{deviceId}', [SecurityDeviceStatusController::class, 'show'])
        ->middleware('permission:loggers.view,production.view')
        ->name('production.security-devices.show');
    Route::get('production/security-devices/{deviceId}/data', [SecurityDeviceStatusController::class, 'data'])
        ->middleware('permission:loggers.view,production.view')
        ->name('production.security-devices.data');
    Route::get('production/security-devices/{deviceId}/cards', [SecurityDeviceStatusController::class, 'cards'])
        ->middleware('permission:loggers.view,production.view')
        ->name('production.security-devices.cards');

    Route::get('production/models', [DeviceModelController::class, 'index'])
        ->middleware('permission:production.view')
        ->name('production.models.index');
    Route::post('production/models', [DeviceModelController::class, 'store'])
        ->middleware('permission:production.create')
        ->name('production.models.store');
    Route::post('production/models/{id}', [DeviceModelController::class, 'update'])
        ->middleware('permission:production.create')
        ->name('production.models.update');
    Route::post('production/models/{id}/firmware', [DeviceModelController::class, 'updateFirmware'])
        ->middleware('permission:production.create')
        ->name('production.models.firmware.update');
    Route::delete('production/models/{id}', [DeviceModelController::class, 'destroy'])
        ->middleware('permission:production.delete')
        ->name('production.models.destroy');

    // Firmware riset & rescue — dikelola dari kartu model di halaman Models
    // (tanpa halaman sendiri), dijaga permission `production.firmware-research`
    // yang tidak diberikan ke role mana pun, sehingga hanya superadmin (yang
    // melewati pengecekan permission) yang bisa memakainya.
    Route::post('production/research-firmware', [ResearchFirmwareController::class, 'store'])
        ->middleware('permission:production.firmware-research')
        ->name('production.research-firmware.store');
    Route::post('production/research-firmware/{id}/activate', [ResearchFirmwareController::class, 'activate'])
        ->middleware('permission:production.firmware-research')
        ->name('production.research-firmware.activate');
    Route::delete('production/research-firmware/{id}', [ResearchFirmwareController::class, 'destroy'])
        ->middleware('permission:production.firmware-research')
        ->name('production.research-firmware.destroy');
    Route::post('production/research-firmware/{id}/known-good', [ResearchFirmwareController::class, 'toggleKnownGood'])
        ->middleware('permission:production.firmware-research')
        ->name('production.research-firmware.known-good');

    // Mode profile catalogue — the sensor/slave templates the Mode Profile Wizard writes to loggers.
    Route::get('production/mode-profiles', [ModeProfileAdminController::class, 'index'])
        ->middleware('permission:production.mode-profiles')
        ->name('production.mode-profiles.index');
    Route::post('production/mode-profiles', [ModeProfileAdminController::class, 'store'])
        ->middleware('permission:production.mode-profiles')
        ->name('production.mode-profiles.store');
    Route::put('production/mode-profiles/{id}', [ModeProfileAdminController::class, 'update'])
        ->middleware('permission:production.mode-profiles')
        ->name('production.mode-profiles.update');
    Route::delete('production/mode-profiles/{id}', [ModeProfileAdminController::class, 'destroy'])
        ->middleware('permission:production.mode-profiles')
        ->name('production.mode-profiles.destroy');

    // Shared sensor library for the mode profiles above.
    Route::post('production/mode-sensors', [ModeSensorController::class, 'store'])
        ->middleware('permission:production.mode-profiles')
        ->name('production.mode-sensors.store');
    Route::put('production/mode-sensors/{key}', [ModeSensorController::class, 'update'])
        ->middleware('permission:production.mode-profiles')
        ->name('production.mode-sensors.update');
    Route::delete('production/mode-sensors/{key}', [ModeSensorController::class, 'destroy'])
        ->middleware('permission:production.mode-profiles')
        ->name('production.mode-sensors.destroy');

    Route::post('api/check-serial', [ProductionController::class, 'checkSerial'])
        ->middleware('permission:production.check-serial')
        ->name('api.check-serial');
    Route::post('api/mqtt/info', [MqttController::class, 'requestInfo'])
        ->middleware('permission:mqtt.request-info')
        ->name('api.mqtt.info');
    Route::post('api/mqtt/poll', [MqttController::class, 'pollAll'])
        ->middleware('permission:mqtt.poll')
        ->name('api.mqtt.poll');
    Route::post('api/mqtt/sensors/get', [MqttController::class, 'getSensorsConfig'])
        ->name('api.mqtt.sensors.get');
    Route::post('api/mqtt/sensors/get-name', [MqttController::class, 'getSensorNames'])
        ->name('api.mqtt.sensors.get-name');
    Route::post('api/mqtt/sensors/set', [MqttController::class, 'setSensorConfig'])
        ->name('api.mqtt.sensors.set');
    Route::post('api/mqtt/sensors/del', [MqttController::class, 'deleteSensorConfig'])
        ->name('api.mqtt.sensors.del');
    Route::post('api/mqtt/sensors/ctrl', [MqttController::class, 'ctrlSensorConfig'])
        ->name('api.mqtt.sensors.ctrl');
    Route::post('api/mqtt/sensors/confirm', [MqttController::class, 'confirmSensorSync'])
        ->name('api.mqtt.sensors.confirm');
    Route::post('api/serial/info/parse', [MqttController::class, 'parseInfoFromSerial'])
        ->name('api.serial.info.parse');
    Route::post('api/serial/leo-send/import', [MqttController::class, 'importLeoSendFromSerial'])
        ->name('api.serial.leo-send.import');
    Route::post('api/serial/info/import', [MqttController::class, 'importInfoFromSerial'])
        ->name('api.serial.info.import');
    Route::post('api/serial/sensors/preview', [MqttController::class, 'previewSensorsFromSerial'])
        ->name('api.serial.sensors.preview');
    Route::post('api/serial/sensors/confirm', [MqttController::class, 'confirmSensorSync'])
        ->name('api.serial.sensors.confirm');
    Route::post('api/serial/sensors/ctrl/import', [MqttController::class, 'importSensorCtrlFromSerial'])
        ->name('api.serial.sensors.ctrl.import');
    Route::post('api/serial/system/set-mode/import', [MqttController::class, 'importSetModeFromSerial'])
        ->name('api.serial.system.set-mode.import');
    Route::post('api/serial/calibration/import', [MqttController::class, 'importCalibrationFromSerial'])
        ->name('api.serial.calibration.import');
    Route::post('api/serial/mode-profile/import', [ModeProfileController::class, 'importSerialApply'])
        ->name('api.serial.mode-profile.import');
    Route::post('api/mqtt/reboot', [MqttController::class, 'reboot'])
        ->name('api.mqtt.reboot');
    // INTERVAL routes removed — firmware locks read/send interval to 1 min (spec §2).
    Route::post('api/mqtt/ftp/set', [MqttController::class, 'setFtp'])
        ->name('api.mqtt.ftp.set');
    Route::post('api/mqtt/ftp/test', [MqttController::class, 'testFtp'])
        ->name('api.mqtt.ftp.test');
    Route::post('api/mqtt/ftp/read', [MqttController::class, 'readFtpFiles'])
        ->name('api.mqtt.ftp.read');
    Route::post('api/mqtt/ftp/get', [MqttController::class, 'getFtpFile'])
        ->name('api.mqtt.ftp.get');
    Route::post('api/mqtt/ftp/download', [MqttController::class, 'downloadFtpFile'])
        ->name('api.mqtt.ftp.download');
    // Read a system-log file's text content from FTP without touching the logger.
    Route::post('api/mqtt/ftp/logcontent', [MqttController::class, 'readFtpLogContent'])
        ->name('api.mqtt.ftp.logcontent');
    // Read a system-log file's text content after asking the logger to upload the latest copy.
    Route::post('api/mqtt/ftp/logview', [MqttController::class, 'viewFtpLog'])
        ->name('api.mqtt.ftp.logview');
    Route::post('api/mqtt/system/set-mode', [MqttController::class, 'setMode'])
        ->name('api.mqtt.system.set-mode');
    Route::get('api/mqtt/mode-profiles/{mode}', [ModeProfileController::class, 'show'])
        ->name('api.mqtt.mode-profiles.show');
    Route::post('api/mqtt/mode-profile/preview', [ModeProfileController::class, 'preview'])
        ->name('api.mqtt.mode-profile.preview');
    Route::post('api/mqtt/mode-profile/apply', [ModeProfileController::class, 'apply'])
        ->name('api.mqtt.mode-profile.apply');
    Route::post('api/mqtt/calibration/set', [MqttController::class, 'setCalibration'])
        ->name('api.mqtt.calibration.set');
    Route::post('api/mqtt/calibration/get', [MqttController::class, 'getCalibration'])
        ->name('api.mqtt.calibration.get');
    Route::post('api/mqtt/protocol/command', [MqttController::class, 'sendProtocolCommand'])
        ->name('api.mqtt.protocol.command');
    // SSE proxy to the LLM; the assistant's tool calls run in the browser (lib/assistant-commands.ts).
    Route::post('assistant/chat', [AssistantController::class, 'chat'])
        ->middleware('throttle:30,1')
        ->name('assistant.chat');
    // Older messages get summarized to keep the model's context (and token bill) small.
    Route::post('assistant/compact', [AssistantController::class, 'compact'])
        ->middleware('throttle:20,1')
        ->name('assistant.compact');
    // Chat history, per signed-in user.
    Route::get('assistant/conversations', [AssistantConversationController::class, 'index'])->name('assistant.conversations.index');
    Route::post('assistant/conversations', [AssistantConversationController::class, 'store'])
        ->middleware('throttle:60,1')->name('assistant.conversations.store');
    Route::get('assistant/conversations/{conversation}', [AssistantConversationController::class, 'show'])->whereNumber('conversation')->name('assistant.conversations.show');
    Route::put('assistant/conversations/{conversation}', [AssistantConversationController::class, 'update'])
        ->middleware('throttle:60,1')->whereNumber('conversation')->name('assistant.conversations.update');
    Route::delete('assistant/conversations/{conversation}', [AssistantConversationController::class, 'destroy'])->whereNumber('conversation')->name('assistant.conversations.destroy');
    // SSE: listen-only live GCM status stream for the topology (EventSource → GET).
    Route::get('api/mqtt/modules/stream', [MqttController::class, 'streamModules'])
        ->name('api.mqtt.modules.stream');
    // SSE: SD→USB copy — publishes COPY/COPY_ALL then streams live progress via EventSource.
    Route::get('api/mqtt/usb/stream', [MqttController::class, 'streamUsbCopy'])
        ->name('api.mqtt.usb.stream');

    // Firmware OTA (spec §3.26)
    Route::post('api/mqtt/ota/check', [OtaController::class, 'check'])
        ->name('api.mqtt.ota.check');
    // GET + SSE so the browser can stream live download progress via EventSource.
    Route::get('api/mqtt/ota/stream', [OtaController::class, 'stream'])
        ->name('api.mqtt.ota.stream');
    Route::post('api/mqtt/ota/install', [OtaController::class, 'install'])
        ->name('api.mqtt.ota.install');
    // GET + SSE: install then stream the reboot lifecycle until the device reports STATUS=1.
    Route::get('api/mqtt/ota/install-stream', [OtaController::class, 'installStream'])
        ->name('api.mqtt.ota.install-stream');

    // TEMPORARY: Compare GET vs GET_ALL sensor formats
    Route::get('api/mqtt/sensors/compare/{id_logger}', function (string $id_logger) {
        $mqtt = new \App\Services\MqttService;

        // Call GET first
        $getResult = $mqtt->requestSensorsGet($id_logger);

        // Then call GET_ALL
        $getAllResult = $mqtt->requestSensorsGetAll($id_logger);

        return response()->json([
            'GET' => $getResult,
            'GET_ALL' => $getAllResult,
        ], 200, [], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE);
    })->name('api.mqtt.sensors.compare');

    // RBAC Management
    Route::get('roles', [RoleController::class, 'index'])
        ->middleware('permission:roles.view')
        ->name('roles.index');
    Route::post('roles', [RoleController::class, 'store'])
        ->middleware('permission:roles.create')
        ->name('roles.store');
    Route::put('roles/{id}', [RoleController::class, 'update'])
        ->middleware('permission:roles.update')
        ->name('roles.update');
    Route::delete('roles/{id}', [RoleController::class, 'destroy'])
        ->middleware('permission:roles.delete')
        ->name('roles.destroy');

    Route::get('users', [UserManagementController::class, 'index'])
        ->middleware('permission:users.view')
        ->name('users.index');
    Route::post('users', [UserManagementController::class, 'store'])
        ->middleware('permission:users.create')
        ->name('users.store');
    Route::put('users/{id}', [UserManagementController::class, 'update'])
        ->middleware('permission:users.update')
        ->name('users.update');
    Route::delete('users/{id}', [UserManagementController::class, 'destroy'])
        ->middleware('permission:users.delete')
        ->name('users.destroy');
    Route::put('users/{id}/roles', [UserManagementController::class, 'updateRoles'])
        ->middleware('permission:users.manage-roles')
        ->name('users.updateRoles');

    Route::put('loggers/{id}/config', [LoggerController::class, 'updateConfig'])
        ->name('loggers.updateConfig');
    // After a GCM binding SET/RST succeeds on the logger page: which GCM units it holds.
    Route::post('loggers/{id}/gcm-binding', [GcmBindingController::class, 'store'])
        ->name('loggers.gcm-binding');
    // After a DIGITAL output SET/DEL (or a SENSORS GET on Sync): the outputs the logger holds.
    Route::put('loggers/{id}/digital-outputs', [DigitalOutputController::class, 'sync'])
        ->name('loggers.digital-outputs');
    Route::post('loggers/export-config', [LoggerController::class, 'exportConfig'])
        ->name('loggers.export-config');
    Route::put('loggers/{id}/project', [LoggerController::class, 'updateProject'])
        ->name('loggers.updateProject');
    Route::put('loggers/{id}', [LoggerController::class, 'update'])
        ->middleware('permission:loggers.create')
        ->name('loggers.update');

    Route::put('loggers/{id}/platform', [LoggerController::class, 'updatePlatform'])
        ->name('loggers.updatePlatform');

    // Data Audit
    Route::get('data-audit', [\App\Http\Controllers\DataAuditController::class, 'index'])->name('data-audit.index');
    Route::get('data-audit/{id}', [\App\Http\Controllers\DataAuditController::class, 'show'])->name('data-audit.show');
    Route::get('data-audit/{id}/status', [\App\Http\Controllers\DataAuditController::class, 'status'])->name('data-audit.status');
    Route::post('data-audit/{id}/backfill', [\App\Http\Controllers\DataAuditController::class, 'backfill'])->name('data-audit.backfill');
    Route::post('data-audit/{id}/retry-failed', [\App\Http\Controllers\DataAuditController::class, 'retryFailed'])->name('data-audit.retry-failed');
    Route::post('data-audit/{id}/resend', [\App\Http\Controllers\DataAuditController::class, 'resendForwarding'])->name('data-audit.resend');
    Route::post('data-audit/{id}/replay', [\App\Http\Controllers\DataAuditController::class, 'replayForwarding'])->name('data-audit.replay');
    Route::get('data-audit/{id}/replay-status', [\App\Http\Controllers\DataAuditController::class, 'replayStatus'])->name('data-audit.replay-status');
    Route::get('data-audit/{id}/resend-status', [\App\Http\Controllers\DataAuditController::class, 'resendStatus'])->name('data-audit.resend-status');

    // Data Masuk — raw incoming readings per logger per day
    Route::get('data-masuk', [\App\Http\Controllers\DataMasukController::class, 'index'])
        ->middleware('permission:loggers.view')
        ->name('data-masuk.index');
    Route::get('data-masuk/{id}/export', [\App\Http\Controllers\DataMasukController::class, 'export'])
        ->middleware('permission:loggers.view')
        ->name('data-masuk.export');

    // Projects CRUD
    Route::get('projects', [ProjectController::class, 'index'])
        ->name('projects.index');
    Route::post('projects', [ProjectController::class, 'store'])
        ->name('projects.store');
    Route::put('projects/{id}', [ProjectController::class, 'update'])
        ->name('projects.update');
    Route::delete('projects/{id}', [ProjectController::class, 'destroy'])
        ->name('projects.destroy');

    // Logger Modes CRUD
    Route::get('logger-modes', [LoggerModeController::class, 'index'])
        ->middleware('permission:production.view')
        ->name('logger-modes.index');
    Route::post('logger-modes', [LoggerModeController::class, 'store'])
        ->middleware('permission:production.create')
        ->name('logger-modes.store');
    Route::put('logger-modes/{id}', [LoggerModeController::class, 'update'])
        ->middleware('permission:production.create')
        ->name('logger-modes.update');
    Route::delete('logger-modes/{id}', [LoggerModeController::class, 'destroy'])
        ->middleware('permission:production.delete')
        ->name('logger-modes.destroy');

    // Sensor CRUD (nested under logger)
    Route::post('loggers/{loggerId}/sensors', [\App\Http\Controllers\SensorController::class, 'store'])
        ->name('sensors.store');
    Route::put('loggers/{loggerId}/sensors/{id}', [\App\Http\Controllers\SensorController::class, 'update'])
        ->name('sensors.update');
    Route::delete('loggers/{loggerId}/sensors/{id}', [\App\Http\Controllers\SensorController::class, 'destroy'])
        ->name('sensors.destroy');
    // Create / edit an entire device (RS485 unified cfg + params upsert; RS232 cfg-only).
    Route::post('loggers/{loggerId}/sensor-devices/{connType}', [\App\Http\Controllers\SensorController::class, 'saveDevice'])
        ->name('sensors.storeDevice');
    Route::put('loggers/{loggerId}/sensor-devices/{connType}/{groupId}', [\App\Http\Controllers\SensorController::class, 'saveDevice'])
        ->name('sensors.saveDevice');
    Route::delete('loggers/{loggerId}/sensor-devices/{connType}/{groupId}', [\App\Http\Controllers\SensorController::class, 'destroyGroup'])
        ->name('sensors.destroyGroup');

    // Cloud SSH — web terminal to remote devices over WireGuard
    Route::get('cloud-ssh', [\App\Http\Controllers\RemoteDeviceController::class, 'index'])
        ->middleware('permission:cloudssh.view')
        ->name('cloud-ssh.index');
    Route::post('cloud-ssh', [\App\Http\Controllers\RemoteDeviceController::class, 'store'])
        ->middleware('permission:cloudssh.manage')
        ->name('cloud-ssh.store');
    Route::put('cloud-ssh/{device}', [\App\Http\Controllers\RemoteDeviceController::class, 'update'])
        ->middleware('permission:cloudssh.manage')
        ->name('cloud-ssh.update');
    Route::delete('cloud-ssh/{device}', [\App\Http\Controllers\RemoteDeviceController::class, 'destroy'])
        ->middleware('permission:cloudssh.manage')
        ->name('cloud-ssh.destroy');
    Route::get('cloud-ssh/{device}/terminal', [\App\Http\Controllers\CloudSshSessionController::class, 'terminal'])
        ->middleware('permission:cloudssh.connect')
        ->name('cloud-ssh.terminal');
    Route::post('cloud-ssh/{device}/session', [\App\Http\Controllers\CloudSshSessionController::class, 'store'])
        ->middleware('permission:cloudssh.connect')
        ->name('cloud-ssh.session');
    Route::post('cloud-web/{device}/session', [CloudWebSessionController::class, 'store'])
        ->middleware(['permission:cloudweb.connect', 'throttle:10,1'])
        ->name('cloud-web.session');

    // Platform Integration CRUD (nested under logger)
    Route::post('loggers/{id}/integrations', [IntegrationController::class, 'store'])
        ->name('integrations.store');
    Route::put('loggers/{id}/integrations/{iid}', [IntegrationController::class, 'update'])
        ->name('integrations.update');
    Route::delete('loggers/{id}/integrations/{iid}', [IntegrationController::class, 'destroy'])
        ->name('integrations.destroy');
    Route::patch('loggers/{id}/integrations/{iid}/toggle', [IntegrationController::class, 'toggle'])
        ->name('integrations.toggle');
});

require __DIR__.'/settings.php';
