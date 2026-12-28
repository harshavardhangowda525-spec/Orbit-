#!/usr/bin/env bash
# On Windows, after `npm run dist`: installs an older copy, and sees it turn itself into the new one.
set -euo pipefail
NEW=$(node -p "require('./package.json').version")
grep -q "version: $NEW" dist/latest.yml
echo "127.0.0.1 orbit-api.infinitywebandapps.workers.dev" >> /c/Windows/System32/drivers/etc/hosts # the real Orbit is left alone
npx electron-builder --win --x64 --publish never -c.extraMetadata.version=0.9.0 -c.directories.output=dist-old -c.publish.provider=generic -c.publish.url=http://127.0.0.1:5058/
node -e "
const fs=require('fs'),h=require('http');
h.createServer((q,r)=>{const f='dist/'+require('path').basename(q.url.split('?')[0]);console.log('asked for',q.url);if(!fs.existsSync(f)){r.statusCode=404;return r.end()}r.setHeader('content-length',fs.statSync(f).size);fs.createReadStream(f).pipe(r)}).listen(5058,'127.0.0.1')" &
FEED=$!
trap 'kill $FEED' EXIT
powershell -NoProfile -Command "Start-Process -Wait -FilePath 'dist-old\\Orbit-for-laptop-Windows.exe' -ArgumentList '/S'"
EXE=$(find "$(cygpath "$LOCALAPPDATA")/Programs" -maxdepth 2 -name 'Orbit for laptop.exe' | head -1)
W=$(cygpath -w "$EXE")
version() { powershell -NoProfile -Command "(Get-Item '$W' -ErrorAction SilentlyContinue).VersionInfo.ProductVersion" 2>/dev/null | tr -d '\r\n ' || true; }
running() { powershell -NoProfile -Command "@(Get-Process 'Orbit for laptop' -ErrorAction SilentlyContinue).Count" | tr -d '\r\n '; }
echo "installed: $(version)"
case "$(version)" in 0.9.0*) ;; *) exit 1;; esac
powershell -NoProfile -Command "Start-Process -FilePath '$W' -ArgumentList '--hidden'"
for _ in $(seq 75); do
  sleep 4
  case "$(version)" in "$NEW"*) if [ "$(running)" -gt 0 ]; then echo "updated itself to $(version), and is open again"; powershell -NoProfile -Command "Stop-Process -Name 'Orbit for laptop' -Force"; exit 0; fi;; esac
done
echo "still $(version), running: $(running)"; exit 1
