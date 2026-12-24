// lantabura: replace the three ghcr.io/lantabura image tags in the raw compose of the Plane service, the way the
// Coolify UI saves a compose, and regenerate the compose file. Restarts nothing. swap.sh feeds it to tinker
// (without these comment lines). FROM and TO come from the environment.
// When FROM and TO name different Plane versions, APP_RELEASE changes with them, in the same transaction: the official
// images follow it. The api service gets NUM_PROXIES 2 when it has none (Plane >= v1.5.2, see deploy/compose.yml).
$from = getenv('FROM'); $to = getenv('TO');
$s = App\Models\Service::find(6);
if ($s === null || $s->uuid !== 'rq9vi9ymq7vqo6yl7iq2qv2g') { echo "ABORT wrong service\n"; return; }
$re = fn ($t) => '/(ghcr\.io\/lantabura\/plane-(?:web|proxy|realtime)):' . preg_quote($t, '/') . '(?![0-9.])/';
$raw = $s->docker_compose_raw;
$n = preg_match_all($re($from), $raw); $m = preg_match_all($re($to), $raw);
if ($n !== 3 || $m !== 0) { echo "ABORT expected 3 x $from and 0 x $to, found $n and $m\n"; return; }
$plane = fn ($t) => preg_replace('/-lb\..*$/', '', $t);
$envs = $s->environment_variables()->where('key', 'APP_RELEASE')->get();
if ($envs->count() !== 1 || $envs[0]->value !== $plane($from)) { echo "ABORT expected one APP_RELEASE = {$plane($from)}, found {$envs->count()}: {$envs->pluck('value')->implode(', ')}\n"; return; }
$raw = preg_replace($re($from), '$1:' . $to, $raw);
if (!preg_match('/^\s+NUM_PROXIES:/m', $raw)) {
    $raw = preg_replace('/^(  api:\R(?: {3,}.*\R|\R)*?)( +)(MINIO_ENDPOINT_SSL:.*\R)/m', "$1$2$3$2NUM_PROXIES: '2'\n", $raw, 1, $added);
    if ($added !== 1) { echo "ABORT no place for NUM_PROXIES in the api service\n"; return; }
}
$s->docker_compose_raw = $raw;
validateDockerComposeForInjection($s->docker_compose_raw);
$dirty = $s->isDirty('docker_compose_raw');
DB::transaction(function () use ($s, $dirty, $envs, $plane, $to) { $envs[0]->update(['value' => $plane($to)]); $s->save(); $s->parse(); if ($dirty) { $s->ensureDockerComposeAccepted(); } });
$s->refresh(); $s->saveComposeConfigs();
echo "SWAP-OK dirty=" . ($dirty ? 'yes' : 'no') . " $to=" . preg_match_all($re($to), $s->docker_compose_raw) . " APP_RELEASE=" . $envs[0]->fresh()->value . "\n";
