// lantabura: replace the three ghcr.io/lantabura image tags in the raw compose of the Plane service, the way the
// Coolify UI saves a compose, and regenerate the compose file. Restarts nothing. swap.sh feeds it to tinker
// (without these comment lines). FROM and TO come from the environment.
$from = getenv('FROM'); $to = getenv('TO');
$s = App\Models\Service::find(6);
if ($s === null || $s->uuid !== 'rq9vi9ymq7vqo6yl7iq2qv2g') { echo "ABORT wrong service\n"; return; }
$re = fn ($t) => '/(ghcr\.io\/lantabura\/plane-(?:web|proxy|realtime)):' . preg_quote($t, '/') . '(?![0-9.])/';
$raw = $s->docker_compose_raw;
$n = preg_match_all($re($from), $raw); $m = preg_match_all($re($to), $raw);
if ($n !== 3 || $m !== 0) { echo "ABORT expected 3 x $from and 0 x $to, found $n and $m\n"; return; }
$s->docker_compose_raw = preg_replace($re($from), '$1:' . $to, $raw);
validateDockerComposeForInjection($s->docker_compose_raw);
$dirty = $s->isDirty('docker_compose_raw');
DB::transaction(function () use ($s, $dirty) { $s->save(); $s->parse(); if ($dirty) { $s->ensureDockerComposeAccepted(); } });
$s->refresh(); $s->saveComposeConfigs();
echo "SWAP-OK dirty=" . ($dirty ? 'yes' : 'no') . " $to=" . preg_match_all($re($to), $s->docker_compose_raw) . "\n";
