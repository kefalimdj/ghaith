#!/usr/bin/env bash
set -euo pipefail
BT=$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)
JAR=$(ls -d "$ANDROID_HOME"/platforms/android-*/android.jar | sort -V | tail -1)
mkdir -p w/assets w/res/drawable w/src w/classes
cp index.html app.js style.css manifest.webmanifest icon-192.png icon-512.png w/assets/
cp icon-512.png w/res/drawable/icon.png
sed -i '/serviceWorker.*register/d' w/assets/app.js
echo '#exp{display:none} #quit{display:block!important} #bye,#pBye{display:block!important} #player:not([hidden])~#bye{display:none!important}' >> w/assets/style.css
cp AndroidManifest.xml w/
cp MainActivity.java w/src/
cd w
"$BT/aapt2" compile --dir res -o res.zip
"$BT/aapt2" link -o app.apk -I "$JAR" --manifest AndroidManifest.xml -A assets res.zip \
  --min-sdk-version 24 --target-sdk-version 34 --version-code "$GITHUB_RUN_NUMBER" --version-name "1.$GITHUB_RUN_NUMBER"
javac -encoding UTF-8 -source 8 -target 8 -classpath "$JAR" -d classes src/MainActivity.java
"$BT/d8" --release --min-api 24 --lib "$JAR" --output . $(find classes -name '*.class')
zip -j app.apk classes.dex
"$BT/zipalign" -f -p 4 app.apk aligned.apk
keytool -genkeypair -keystore key.jks -storepass android -keypass android -alias ghaith -keyalg RSA -keysize 2048 -validity 10000 -dname CN=Ghaith
"$BT/apksigner" sign --ks key.jks --ks-pass pass:android --out ../ghaith.apk aligned.apk
"$BT/apksigner" verify ../ghaith.apk
