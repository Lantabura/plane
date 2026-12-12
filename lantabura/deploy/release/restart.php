// lantabura: step 3, the "Restart" button of the Plane service (not "Pull latest images"). Run in tinker.
$s = App\Models\Service::find(6); App\Actions\Service\RestartService::run($s, false); echo "RESTART-DISPATCHED\n";
