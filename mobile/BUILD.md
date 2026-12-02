# Avtopark APK yig'ish (Windows, Flutter + Android SDK o'rnatilgan kompyuter)

Papka: D:\Mobil dasturlar\DUOO\avtopark-mobile  (lib\, assets\, pubspec.yaml shu yerda)

1. cd "D:\Mobil dasturlar\DUOO\avtopark-mobile"
2. flutter create --org uz.atx --project-name avtopark_mobile --platforms android .
   (mavjud lib\main.dart va pubspec.yaml saqlanadi; agar pubspec ustidan yozilsa, zaxiradan qaytaring)
3. android\app\src\main\AndroidManifest.xml:
   - <manifest> ichiga: <uses-permission android:name="android.permission.INTERNET"/>
   - <application> ga: android:label="Avtopark" android:usesCleartextTraffic="true"
4. flutter pub get
5. dart run flutter_launcher_icons
6. dart run flutter_native_splash:create
7. flutter build apk --release
   Natija: build\app\outputs\flutter-apk\app-release.apk
