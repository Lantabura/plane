# lantabura: shared settings of the release scripts. Sourced, not run. Runs on the server, as root.
# FROM and TO are full image tags, for example FROM=v1.5.1-lb.3 TO=v1.5.1-lb.4.
P=rq9vi9ymq7vqo6yl7iq2qv2g                         # Coolify service uuid of Plane (service id 6)
B=/mnt/data/plane/backups                          # backups, on the NAS disk (/dev/sda1), never the system disk
W="${W:-/root/lantabura-release}"                  # these scripts and the stamp of the current release
G=/data/coolify/services/$P/docker-compose.yml     # the compose Coolify generates from the raw compose

need_tags() {
  [[ "${FROM:-}" =~ ^v[0-9]+\.[0-9]+\.[0-9]+-lb\.[0-9]+(\.[0-9]+)?$ && "${TO:-}" =~ ^v[0-9]+\.[0-9]+\.[0-9]+-lb\.[0-9]+(\.[0-9]+)?$ ]] || {
    echo "set FROM and TO, for example FROM=v1.5.1-lb.3 TO=v1.5.1-lb.4" >&2
    exit 2
  }
}

# One line per container of the service: name, then every mount (volume name or host path : destination).
mounts() {
  for c in $(docker ps --format '{{.Names}}' | grep -- "-$P\$" | sed "s/-$P\$//" | sort); do
    docker inspect "$c-$P" --format "$c{{range .Mounts}} {{if .Name}}{{.Name}}{{else}}{{.Source}}{{end}}:{{.Destination}}{{end}}"
  done
}
