#!/usr/bin/env bash
# Builds Headlines.apk (debug, installable for testing). Works in Google Cloud Shell or any Linux with Java 21.
set -e
cd "$(dirname "$0")/.."
export ANDROID_HOME="$HOME/android-sdk"; export ANDROID_SDK_ROOT="$ANDROID_HOME"
# Java 21
if ! java -version 2>&1 | grep -q '"21'; then
  J=$(ls -d /usr/lib/jvm/*21* 2>/dev/null | head -1)
  if [ -z "$J" ]; then sudo apt-get update -qq && sudo apt-get install -y -qq openjdk-21-jdk-headless >/dev/null; J=$(ls -d /usr/lib/jvm/*21* | head -1); fi
  export JAVA_HOME="$J"; export PATH="$J/bin:$PATH"
fi
# Android SDK
if [ ! -x "$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" ]; then
  mkdir -p "$ANDROID_HOME/cmdline-tools" && cd "$ANDROID_HOME/cmdline-tools"
  curl -sSLo t.zip https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip
  unzip -q t.zip && rm t.zip && mv cmdline-tools latest && cd - >/dev/null
fi
yes | "$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" --licenses >/dev/null
"$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" "platform-tools" "platforms;android-36" "build-tools;36.0.0" >/dev/null
npm install --silent
mkdir -p www && cp ../docs/index.html ../docs/privacy.html www/
[ -d android ] || npx cap add android
echo "sdk.dir=$ANDROID_HOME" > android/local.properties
cp overrides/AndroidManifest.xml android/app/src/main/
cp -r overrides/res/. android/app/src/main/res/
npx cap sync android
cd android && chmod +x gradlew && ./gradlew assembleDebug --no-daemon -q
cp app/build/outputs/apk/debug/app-debug.apk ~/Headlines.apk
ls -lh ~/Headlines.apk && echo "BUILD OK: ~/Headlines.apk"
