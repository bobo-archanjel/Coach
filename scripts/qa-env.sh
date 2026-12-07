#!/usr/bin/env bash
# QA prostredie pre agentov qa-trener / qa-klient (.claude/agents/qa-*.md).
#
#   scripts/qa-env.sh up     — 2× next dev (3010 tréner, 3020 klient, oddelený distDir)
#                              + 2× browser server (4010 tréner, 4020 klient)
#   scripts/qa-env.sh down   — zastaví všetko na portoch 3010/3020/4010/4020
#   scripts/qa-env.sh status — čo beží
#
#   QA_HEADED=1 scripts/qa-env.sh up   — viditeľné okná Chromia (sledovať test naživo)
#
# Server na :3000 (tvoj bežný `npm run dev`) sa nikdy nedotkne. Každá QA inštancia má
# vlastný distDir (.next-qa-*), inak si `next dev` inštancie navzájom rozbijú build cache.
# `next dev` pri štarte prepíše tsconfig.json + next-env.d.ts — skript ich po štarte vráti.
set -euo pipefail
cd "$(dirname "$0")/.."

LOG=.qa-profiles/logs
mkdir -p "$LOG"

wait_http() { # url, timeout s
  local url=$1 t=${2:-180}
  for _ in $(seq "$t"); do
    curl -s -o /dev/null "$url" && return 0
    sleep 1
  done
  echo "Timeout: $url neodpovedá (log v $LOG/)" >&2
  return 1
}

port_busy() { lsof -ti "tcp:$1" -sTCP:LISTEN >/dev/null 2>&1; }

case "${1:-up}" in
  up)
    for p in 3010 3020 4010 4020; do
      if port_busy "$p"; then echo "Port $p je obsadený — najprv scripts/qa-env.sh down" >&2; exit 1; fi
    done
    for f in tsconfig.json next-env.d.ts; do cp "$f" "$LOG/$f.bak"; done

    QA_DIST_DIR=.next-qa-trainer nohup npx next dev -p 3010 >"$LOG/app-trainer.log" 2>&1 &
    QA_DIST_DIR=.next-qa-client nohup npx next dev -p 3020 >"$LOG/app-client.log" 2>&1 &
    wait_http http://localhost:3010/prihlasenie
    wait_http http://localhost:3020/prihlasenie
    for f in tsconfig.json next-env.d.ts; do cp "$LOG/$f.bak" "$f"; done

    QA_HEADED=${QA_HEADED:-0} nohup node scripts/qa-browser-server.mjs trainer 3010 4010 >"$LOG/browser-trainer.log" 2>&1 &
    QA_HEADED=${QA_HEADED:-0} nohup node scripts/qa-browser-server.mjs client 3020 4020 >"$LOG/browser-client.log" 2>&1 &
    for p in 4010 4020; do
      for _ in $(seq 60); do port_busy "$p" && break; sleep 1; done
      port_busy "$p" || { echo "Browser server na :$p nenaštartoval ($LOG/)" >&2; exit 1; }
    done
    echo "QA prostredie beží: tréner app :3010 / browser :4010, klient app :3020 / browser :4020"
    ;;
  down)
    for p in 4010 4020 3010 3020; do
      pids=$(lsof -ti "tcp:$p" -sTCP:LISTEN 2>/dev/null || true)
      [ -n "$pids" ] && kill $pids 2>/dev/null || true
    done
    echo "QA prostredie zastavené."
    ;;
  status)
    for p in 3010 3020 4010 4020; do
      if port_busy "$p"; then echo ":$p beží"; else echo ":$p —"; fi
    done
    ;;
  *)
    echo "Použitie: scripts/qa-env.sh up|down|status" >&2
    exit 1
    ;;
esac
