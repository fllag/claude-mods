#!/bin/bash
# Monta o Semana.app a partir do mod e instala em ~/Applications.
# Rode de novo depois de atualizar o mod para o app pegar o painel novo.
#
#   ./instalar.sh            # instala em ~/Applications
#   DESTINO=/Applications ./instalar.sh
set -euo pipefail

AQUI="$(cd "$(dirname "$0")" && pwd)"
MOD="$(dirname "$AQUI")"
DESTINO="${DESTINO:-$HOME/Applications}"
VERSAO="$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$MOD/.claude-plugin/plugin.json" | head -1)"

NODE="$(command -v node || true)"
for c in /opt/homebrew/bin/node /usr/local/bin/node; do
  [ -z "$NODE" ] && [ -x "$c" ] && NODE="$c"
done
if [ -z "$NODE" ]; then
  echo "Precisa do Node.js 22.13 ou mais novo. Instale com: brew install node" >&2
  exit 1
fi
if ! command -v swiftc >/dev/null; then
  echo "Precisa das ferramentas de linha de comando do Xcode. Instale com: xcode-select --install" >&2
  exit 1
fi

OBRA="$(mktemp -d)"
trap 'rm -rf "$OBRA"' EXIT
APP="$OBRA/Semana.app"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/web"

echo "1/4 Painel e dados do mod"
NODE_NO_WARNINGS=1 "$NODE" "$AQUI/gerar.mjs" "$MOD/hooks" "$APP/Contents/Resources/web"
cp "$AQUI/web/index.html" "$AQUI/web/app.js" "$APP/Contents/Resources/web/"
cp "$AQUI/buscar.mjs" "$APP/Contents/Resources/"

echo "2/4 App"
swiftc -O -swift-version 5 -target "$(uname -m)-apple-macos14.0" \
  -o "$APP/Contents/MacOS/Semana" "$AQUI/Semana.swift"

echo "3/4 Ícone"
swiftc -swift-version 5 -o "$OBRA/icone" "$AQUI/icone.swift"
"$OBRA/icone" "$OBRA/icone.png"
mkdir "$OBRA/Semana.iconset"
for t in 16 32 128 256 512; do
  sips -z $t $t "$OBRA/icone.png" --out "$OBRA/Semana.iconset/icon_${t}x${t}.png" >/dev/null
  sips -z $((t * 2)) $((t * 2)) "$OBRA/icone.png" --out "$OBRA/Semana.iconset/icon_${t}x${t}@2x.png" >/dev/null
done
iconutil -c icns "$OBRA/Semana.iconset" -o "$APP/Contents/Resources/Semana.icns"

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Semana</string>
  <key>CFBundleDisplayName</key><string>Semana</string>
  <key>CFBundleIdentifier</key><string>com.hospedin.semana</string>
  <key>CFBundleExecutable</key><string>Semana</string>
  <key>CFBundleIconFile</key><string>Semana</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>${VERSAO}</string>
  <key>CFBundleVersion</key><string>${VERSAO}</string>
  <key>CFBundleDevelopmentRegion</key><string>pt-BR</string>
  <key>LSMinimumSystemVersion</key><string>14.0</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.productivity</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSCalendarsFullAccessUsageDescription</key><string>O Semana lê as reuniões da semana para mostrar no painel. Nada sai do seu Mac.</string>
  <key>NSCalendarsUsageDescription</key><string>O Semana lê as reuniões da semana para mostrar no painel. Nada sai do seu Mac.</string>
  <key>NSHumanReadableCopyright</key><string>Hospedin. Mod semana ${VERSAO}.</string>
</dict>
</plist>
PLIST

codesign --force --deep --sign - "$APP" >/dev/null 2>&1

echo "4/4 Instalando em $DESTINO"
mkdir -p "$DESTINO"
if pgrep -xq Semana; then
  osascript -e 'quit app "Semana"' >/dev/null 2>&1 || true
  sleep 1
fi
rm -rf "$DESTINO/Semana.app"
cp -R "$APP" "$DESTINO/"

echo "Pronto: $DESTINO/Semana.app (versão $VERSAO)"
