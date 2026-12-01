#!/usr/bin/env bash
# Builds QuantumSafe-Chat.apk without Gradle (aapt2 -> javac -> d8 -> zipalign -> apksigner), the same
# toolchain as SoftSync. Needs JDK 17 and the Android SDK (build-tools 34, platform 34) in
# %LOCALAPPDATA%\Android\Sdk or $ANDROID_SDK_ROOT. Icons come from `node scripts/make-icons.mjs`.
#   bash android/build.sh
set -euo pipefail
cd "$(dirname "$0")"
SDK="${ANDROID_SDK_ROOT:-${LOCALAPPDATA:-}/Android/Sdk}"
BT="$SDK/build-tools/34.0.0"
AJ="$SDK/platforms/android-34/android.jar"
PY=""
for candidate in python python3 py; do   # skips the Windows Store "python3" stub, which does not run
  if "$candidate" -c "import zipfile" >/dev/null 2>&1; then PY="$candidate"; break; fi
done
[ -n "$PY" ] || { echo "Python 3 is required"; exit 1; }
OUT="../QuantumSafe-Chat.apk"
rm -rf build && mkdir -p build/gen build/obj build/res build/apk

echo "1/5 resources"
"$BT/aapt2" compile --dir res -o build/res/res.zip
"$BT/aapt2" link -o build/apk/base.apk -I "$AJ" --manifest AndroidManifest.xml -A assets \
  --java build/gen --min-sdk-version 24 --target-sdk-version 34 build/res/res.zip

echo "2/5 java"
javac -nowarn -Xlint:-options --release 8 -encoding UTF-8 -classpath "$AJ" -d build/obj \
  src/com/quantumsafe/chat/MainActivity.java build/gen/com/quantumsafe/chat/R.java

echo "3/5 dex"
java -cp "$BT/lib/d8.jar" com.android.tools.r8.D8 --release --min-api 24 --lib "$AJ" \
  --output build/apk $(find build/obj -name '*.class')
"$PY" - <<'PYEOF'
import zipfile
with zipfile.ZipFile("build/apk/base.apk", "a", zipfile.ZIP_DEFLATED) as z:
    z.write("build/apk/classes.dex", "classes.dex")
PYEOF

echo "4/5 align"
"$BT/zipalign" -p -f 4 build/apk/base.apk build/apk/aligned.apk

echo "5/5 sign"
# The release key is created once and must be kept (and never committed): Android only installs
# updates signed with the same key.
if [ ! -f quantumsafe-release.jks ]; then
  PASS=$("$PY" -c "import secrets; print(secrets.token_urlsafe(18))")
  printf '%s' "$PASS" > keystore-password.txt
  keytool -genkeypair -keystore quantumsafe-release.jks -alias quantumsafe -keyalg RSA -keysize 3072 -validity 10000 \
    -storepass "$PASS" -keypass "$PASS" -dname "CN=QuantumSafe Chat" >/dev/null 2>&1
fi
PASS=$(cat keystore-password.txt)
java -jar "$BT/lib/apksigner.jar" sign --ks quantumsafe-release.jks --ks-key-alias quantumsafe \
  --ks-pass "pass:$PASS" --key-pass "pass:$PASS" --out "$OUT" build/apk/aligned.apk
java -jar "$BT/lib/apksigner.jar" verify --verbose "$OUT" | head -4
ls -la "$OUT"
